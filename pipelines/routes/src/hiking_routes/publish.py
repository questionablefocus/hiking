"""Load a run into D1 and R2 with Wrangler, for one target: local, preview or production.

1. Read the live routes rows and aliases, and work out the changes that fit this run's write budget (d1_diff).
   A dry run stops here and reports them.
2. Upload the R2 objects whose content changed (compared with the manifest of SHA-256s saved by the last run),
   except those of rows whose change is still pending, so a row never points at objects newer than itself.
3. Load the changes into D1 (one SQL file, ending with the import_runs row).
4. Delete the R2 objects of routes that were removed, check the name search index, and save the manifest.
5. Write the overview the app browses from (overview.py), if it changed: its two files, then overview/current.json.

A run with unchanged OSM data writes no route rows and uploads nothing. Delete routes/_manifest.json from the
bucket to force every object to be uploaded again.
"""

import hashlib
import json
import re
import subprocess
import tempfile
from concurrent.futures import ThreadPoolExecutor
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Literal

from .d1_diff import LiveState, describe, live_json_rows, read_live_state
from .d1_import import ImportBatch, Provenance, prepare_import, write_import_sql
from .overview import CURRENT_OVERVIEW_KEY, build_overview
from .r2_objects import R2Object, write_objects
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


def publish(
    target: Target, run: RunToPublish, work_dir: Path, *, max_rows_written: int, dry_run: bool = False
) -> ImportBatch:
    live = read_live_state(lambda sql: live_json_rows(_d1_command(target, sql)))
    batch = prepare_import(live, run.rows, run.provenance, max_rows_written)
    print(describe(batch.applied, batch.pending))
    if dry_run:
        return batch

    uploaded = read_manifest(target)
    hashes = {obj.key: _sha256(obj.body) for obj in run.objects}
    pending_ids = {row_id for unit in batch.pending for row_id in unit.written_ids}
    held_back = _object_keys([asdict(row) for row in run.rows if row.id in pending_ids])
    changed = [obj for obj in run.objects if uploaded.get(obj.key) != hashes[obj.key] and obj.key not in held_back]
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

    removed = sorted(_object_keys([row for unit in batch.applied for row in unit.deleted_rows]) - hashes.keys())
    if removed:
        print(f"Deleting {len(removed)} objects of routes that were removed")
        with ThreadPoolExecutor(target.upload_threads) as pool:
            list(pool.map(lambda key: delete_object(target, key), removed))
    warn_if_search_index_drifted(target)
    manifest = {key: digest for key, digest in uploaded.items() if key not in removed}
    manifest |= {obj.key: hashes[obj.key] for obj in changed}
    if manifest != uploaded:
        write_manifest(target, manifest)
    publish_overview(target, run, live_rows_after_load(run, live, pending_ids))
    return batch


def live_rows_after_load(run: RunToPublish, live: LiveState, pending_ids: set[str]) -> list[RouteRow]:
    """The run's rows as the app will find them once this load is done: all of them except new routes that wait
    for a later run. A changed route that waits is shown as it is in the run, so it isn't missing meanwhile."""
    return [row for row in run.rows if row.id not in pending_ids or row.id in live.rows]


def publish_overview(target: Target, run: RunToPublish, rows: list[RouteRow]) -> None:
    """Uploads the overview of these rows if it differs from the current one: its two files first, then
    overview/current.json naming them, then deletes the overview before the one it replaces."""
    overview = build_overview(rows, {obj.key: obj.body for obj in run.objects})
    current = read_json_object(target, CURRENT_OVERVIEW_KEY)
    if current and (current.get("routes"), current.get("lines")) == (overview.routes.key, overview.lines.key):
        print("Overview unchanged")
        return
    new_current = overview.current(current)
    write_objects([overview.routes, overview.lines, new_current], run.objects_root)
    for obj in (overview.routes, overview.lines, new_current):
        put_object(target, obj, run.objects_root / obj.key)
    retired = (current or {}).get("previous", {})
    for key in sorted(set(retired.values()) - {overview.routes.key, overview.lines.key}):
        delete_object(target, key)
    print(
        f"Overview: {len(overview.routes_summaries())} main routes; wrote {overview.routes.key}, {overview.lines.key}"
    )


def describe_reported_usage(load_output: str) -> str:
    """D1's own count of rows read and written for the load, summed over the result entries in Wrangler's JSON
    output, to check the budget's estimates against. Local D1 doesn't report them."""
    read = [int(value) for value in re.findall(r'"rows_read":\s*(\d+)', load_output)]
    written = [int(value) for value in re.findall(r'"rows_written":\s*(\d+)', load_output)]
    if not (read and written):
        return "D1 didn't report rows read and written"
    return f"D1 reported {sum(read):,} rows read and {sum(written):,} rows written"


def _object_keys(rows: list[dict]) -> set[str]:
    """R2 keys of rows, as read from D1 or as RouteRow fields."""
    return {row[key] for row in rows for key in ("geometry_key", "profile_key")}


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
    return read_json_object(target, MANIFEST_KEY) or {}


def read_json_object(target: Target, key: str) -> dict | None:
    """A JSON object from the bucket, or None if it isn't there (or isn't JSON)."""
    try:
        body = _wrangler("r2", "object", "get", f"{target.bucket}/{key}", target.location_flag, "--pipe", capture=True)
        return json.loads(body)
    except (RuntimeError, json.JSONDecodeError):
        return None


def write_manifest(target: Target, manifest: dict[str, str]) -> None:
    with tempfile.TemporaryDirectory() as directory:
        path = Path(directory) / "manifest.json"
        body = json.dumps(manifest, sort_keys=True).encode()
        path.write_bytes(body)
        put_object(target, R2Object(MANIFEST_KEY, "application/json", body), path)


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
