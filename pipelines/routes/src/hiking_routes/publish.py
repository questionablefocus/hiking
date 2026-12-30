"""Load a run into D1 and R2 with Wrangler, for one target: local, preview or production.

1. Read the live routes rows and aliases, and work out the changes that fit this run's write budget (d1_diff).
   A dry run stops here and reports them.
2. Upload the R2 objects whose content changed (compared with the manifest of SHA-256s saved by the last run),
   except those of rows whose change is still pending, so a row never points at objects newer than itself.
3. Load the changes into D1 (one SQL file, ending with the import_runs row).
4. Delete the R2 objects of routes that were removed, check the name search index, and save the manifest.
5. Write the overview the app browses from (overview.py), if it changed: its three files, then overview/current.json.

A run with unchanged OSM data writes no route rows and uploads nothing. Delete routes/_manifest.json from the
bucket to force every object to be uploaded again.
"""

import hashlib
import json
import re
import subprocess
import tempfile
from concurrent.futures import ThreadPoolExecutor
from dataclasses import asdict, dataclass, field, replace
from pathlib import Path
from typing import Literal

from .d1_diff import LiveState, describe, live_json_rows, read_live_state
from .d1_import import ImportBatch, Provenance, prepare_import, write_import_sql
from .overview import CURRENT_OVERVIEW_KEY, OverviewEntries, OverviewPointer, build_overview, next_pointer
from .r2_objects import R2Object
from .route_rows import RouteRow

REPO_ROOT = Path(__file__).resolve().parents[4]
MANIFEST_KEY = "routes/_manifest.json"
REMOTE_UPLOAD_THREADS = 8  # local R2 state can't take parallel writers
ATTEMPTS = 3

TargetName = Literal["local", "preview", "production"]


@dataclass(frozen=True)
class Target:
    """Where a run is loaded. Names match the bindings and resources in wrangler.jsonc."""

    name: TargetName
    database: str
    bucket: str

    @property
    def location_flag(self) -> str:
        return "--local" if self.name == "local" else "--remote"

    @property
    def upload_threads(self) -> int:
        return 1 if self.name == "local" else REMOTE_UPLOAD_THREADS


TARGETS: dict[TargetName, Target] = {
    # Local runs go through the binding, so `pnpm dev` sees the same .wrangler/state as wrangler does.
    "local": Target("local", database="CORE_DB", bucket="hiking-assets"),
    "preview": Target("preview", database="hiking-preview-core", bucket="hiking-preview-assets"),
    "production": Target("production", database="hiking-core", bucket="hiking-assets"),
}


@dataclass(frozen=True)
class RunToPublish:
    rows: list[RouteRow]
    objects: list[R2Object]
    objects_root: Path  # the objects laid out by key
    provenance: Provenance
    countries: tuple[str, ...]  # the run owns the routes passing through these: it never touches the others
    merged_into: dict[str, str] = field(default_factory=dict)  # rows merged into another: old ID → new ID


def publish(
    target: Target, run: RunToPublish, work_dir: Path, *, max_rows_written: int, dry_run: bool = False
) -> ImportBatch:
    live = read_live_state(lambda sql: live_json_rows(_d1_command(target, sql))).owned_by(run.countries)
    batch = prepare_import(live, run.rows, run.provenance, max_rows_written, run.merged_into)
    print(describe(batch.applied, batch.pending))
    if dry_run:
        return batch

    uploaded = read_manifest(target)
    hashes = {obj.key: _sha256(obj.body) for obj in run.objects}
    pending_ids = {row_id for unit in batch.pending for row_id in unit.written_ids}
    held_back = tuple(_object_prefix(asdict(row)) for row in run.rows if row.id in pending_ids)
    changed = [
        obj for obj in run.objects if uploaded.get(obj.key) != hashes[obj.key] and not obj.key.startswith(held_back)
    ]
    print(f"Uploading {len(changed)} of {len(run.objects)} objects to {target.bucket} ({target.name})")
    with ThreadPoolExecutor(target.upload_threads) as pool:
        list(pool.map(lambda obj: put_object(target, obj, run.objects_root / obj.key), changed))

    import_sql = write_import_sql(batch, work_dir / "import.sql")
    print(f"Loading {import_sql.name} into {target.database} ({target.name}), status {batch.status}")
    load_output = _wrangler(
        "d1",
        "execute",
        target.database,
        target.location_flag,
        "--yes",
        "--file",
        str(import_sql.resolve()),
        capture=True,
    )
    estimate = sum(unit.estimated_rows_written for unit in batch.applied)
    print(f"{describe_reported_usage(load_output)} (estimated ~{estimate} rows written)")

    removed = stale_object_keys(run, [row for unit in batch.applied for row in unit.deleted_rows], uploaded, held_back)
    if removed:
        print(f"Deleting {len(removed)} objects of routes that were removed, or that a route no longer has")
        with ThreadPoolExecutor(target.upload_threads) as pool:
            list(pool.map(lambda key: delete_object(target, key), removed))
    warn_if_search_index_drifted(target)
    manifest = {key: digest for key, digest in uploaded.items() if key not in removed}
    manifest |= {obj.key: hashes[obj.key] for obj in changed}
    if manifest != uploaded:
        write_manifest(target, manifest)
    publish_overview(
        target, run, live_rows_after_load(run, live, pending_ids), waiting_ids=pending_ids & live.rows.keys()
    )
    return batch


def live_rows_after_load(run: RunToPublish, live: LiveState, pending_ids: set[str]) -> list[RouteRow]:
    """The run's rows as the app will find them once this load is done. A new route that waits for a later run is
    left out; a changed one that waits keeps its live slug, so its link works until its change loads."""
    rows = []
    for row in run.rows:
        if row.id not in pending_ids:
            rows.append(row)
        elif row.id in live.rows:
            rows.append(replace(row, slug=live.rows[row.id]["slug"]))
    return rows


def publish_overview(
    target: Target, run: RunToPublish, rows: list[RouteRow], waiting_ids: set[str] | frozenset[str] = frozenset()
) -> None:
    """Uploads the overview of these rows if it isn't the current one: its new files first, then
    overview/current.json naming them, then deletes the files neither the new set nor the one it replaced use.
    Routes outside the run's countries are kept from the current overview as they are, and so are the walking
    times of live rows whose change waits for a later load (`waiting_ids`)."""
    existing_body = read_json_object(target, CURRENT_OVERVIEW_KEY, missing_ok=True)
    existing = OverviewPointer.from_json(existing_body) if existing_body else None
    current = current_entries(target, existing) if existing else None
    kept = current.outside(run.countries) if current else None
    held = {e["id"]: e["walkingSeconds"] for e in (current.walking_times if current else []) if e["id"] in waiting_ids}
    overview = build_overview(rows, {obj.key: obj.body for obj in run.objects}, kept, held)
    pointer, retired = next_pointer(existing, overview.keys)
    if pointer is None:
        print("Overview unchanged")
        return
    already_uploaded = existing.current.as_set() if existing else set()
    for obj in overview.files:
        if obj.key not in already_uploaded:
            put_body(target, obj)
    put_body(target, pointer.to_object())
    for key in sorted(retired):
        delete_object(target, key)
    print(f"Overview of {overview.route_count} main routes: {', '.join(obj.key for obj in overview.files)}")


def current_entries(target: Target, pointer: OverviewPointer) -> OverviewEntries:
    """The entries of the overview the pointer names. Its files must be readable: an overview rebuilt without them
    would drop every other country's routes. (A pointer from before walking times were in the overview has none.)"""
    routes_body = _read_json(target, pointer.current.routes)
    lines_body = _read_json(target, pointer.current.lines)
    walking_times_key = pointer.current.walking_times
    walking_times_body = _read_json(target, walking_times_key) if walking_times_key else []
    return OverviewEntries.from_files(routes_body, lines_body, walking_times_body)


def _read_json(target: Target, key: str):
    return json.loads(
        _wrangler("r2", "object", "get", f"{target.bucket}/{key}", target.location_flag, "--pipe", capture=True)
    )


def describe_reported_usage(load_output: str) -> str:
    """D1's own count of rows read and written for the load, summed over the result entries in Wrangler's JSON
    output, to check the budget's estimates against. Local D1 doesn't report them."""
    read = [int(value) for value in re.findall(r'"rows_read":\s*(\d+)', load_output)]
    written = [int(value) for value in re.findall(r'"rows_written":\s*(\d+)', load_output)]
    if not (read and written):
        return "D1 didn't report rows read and written"
    return f"D1 reported {sum(read):,} rows read and {sum(written):,} rows written"


def stale_object_keys(
    run: RunToPublish, deleted_rows: list[dict], uploaded: dict[str, str], held_back: tuple[str, ...]
) -> list[str]:
    """R2 keys to delete: every object of a removed row, and any object a row of the run no longer has (a long route
    that got shorter has fewer along-route sections). A row's objects are everything under its key prefix. Rows whose
    change waits for a later load keep theirs."""
    produced = {obj.key for obj in run.objects}
    removed_prefixes = {_object_prefix(row) for row in deleted_rows}
    run_prefixes = {_object_prefix(asdict(row)) for row in run.rows} - set(held_back)
    owned = tuple(removed_prefixes | run_prefixes)
    known = set(uploaded) | {row[key] for row in deleted_rows for key in ("geometry_key", "profile_key")}
    return sorted(key for key in known if key.startswith(owned) and key not in produced)


def _object_prefix(row: dict) -> str:
    """The folder of a row's R2 objects (routes/osm-relation-<id>/), as read from D1 or as RouteRow fields."""
    return row["geometry_key"].rsplit("/", 1)[0] + "/"


def warn_if_search_index_drifted(target: Target) -> None:
    """routes_fts follows routes through its triggers. Its integrity check (reads only) fails if it has drifted,
    e.g. after a VACUUM renumbered rowids. A rebuild rewrites the whole index (thousands of rows written), so it's
    left to a person: INSERT INTO routes_fts (routes_fts) VALUES ('rebuild')."""
    try:
        _d1_command(target, "INSERT INTO routes_fts (routes_fts) VALUES ('integrity-check')")
    except RuntimeError:
        print("WARNING: the routes name search index has drifted from routes; rebuild it by hand (see docs/schema.md)")


def _d1_command(target: Target, sql: str) -> str:
    return _wrangler("d1", "execute", target.database, target.location_flag, "--json", "--command", sql, capture=True)


def read_manifest(target: Target) -> dict[str, str]:
    """Key → SHA-256 of the objects the last successful run uploaded. Empty (upload everything) if there's none."""
    return read_json_object(target, MANIFEST_KEY, missing_ok=True, unreadable_ok=True) or {}


def read_json_object(target: Target, key: str, *, missing_ok: bool, unreadable_ok: bool = False) -> dict | None:
    """A JSON object from the bucket. None if it isn't there (with missing_ok); any other failure to read it is
    raised unless unreadable_ok, so a passing network error isn't taken for "there's none"."""
    try:
        body = _wrangler("r2", "object", "get", f"{target.bucket}/{key}", target.location_flag, "--pipe", capture=True)
        return json.loads(body)
    except RuntimeError as error:
        if (missing_ok and _is_missing_key(error)) or unreadable_ok:
            return None
        raise
    except json.JSONDecodeError:
        if unreadable_ok:
            return None
        raise


def _is_missing_key(error: RuntimeError) -> bool:
    message = str(error).lower()
    return "does not exist" in message or "not found" in message


def write_manifest(target: Target, manifest: dict[str, str]) -> None:
    put_body(target, R2Object(MANIFEST_KEY, "application/json", json.dumps(manifest, sort_keys=True).encode()))


def put_body(target: Target, obj: R2Object) -> None:
    """Uploads an object made in memory (put_object needs a file, as Wrangler does)."""
    with tempfile.TemporaryDirectory() as directory:
        path = Path(directory) / "body"
        path.write_bytes(obj.body)
        put_object(target, obj, path)


def _sha256(body: bytes) -> str:
    return hashlib.sha256(body).hexdigest()


def put_object(target: Target, obj: R2Object, path: Path) -> None:
    _wrangler_with_retries(
        "r2",
        "object",
        "put",
        f"{target.bucket}/{obj.key}",
        target.location_flag,
        "--file",
        str(path.resolve()),
        "--content-type",
        obj.content_type,
        capture=True,
    )


def delete_object(target: Target, key: str) -> None:
    _wrangler_with_retries("r2", "object", "delete", f"{target.bucket}/{key}", target.location_flag, capture=True)


def _wrangler_with_retries(*arguments: str, capture: bool = False) -> str:
    """Object puts and deletes are idempotent, so a dropped connection is retried."""
    for attempt in range(1, ATTEMPTS + 1):
        try:
            return _wrangler(*arguments, capture=capture)
        except RuntimeError:
            if attempt == ATTEMPTS:
                raise
            print(f"  retrying wrangler {' '.join(arguments[:4])}")
    raise AssertionError("unreachable")


def _wrangler(*arguments: str, capture: bool = False) -> str:
    """Runs the repo's pinned Wrangler from the repo root, so it reads wrangler.jsonc and the local state."""
    result = subprocess.run(
        ["pnpm", "exec", "wrangler", *arguments],
        cwd=REPO_ROOT,
        check=False,
        text=True,
        capture_output=capture,
    )
    if result.returncode != 0:
        detail = f"\n{result.stdout}\n{result.stderr}" if capture else ""
        raise RuntimeError(f"wrangler {' '.join(arguments[:4])} failed{detail}")
    return result.stdout if capture else ""
