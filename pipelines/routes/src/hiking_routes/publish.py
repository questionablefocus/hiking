"""Load a run into D1 and R2 with Wrangler, for one target: local, preview or production.

Order matters, so the app never sees a row whose objects aren't there yet:
1. upload the R2 objects that changed;
2. run the D1 import SQL (upsert, delete routes that dropped out);
3. delete the R2 objects of routes that dropped out, and check the name search index (rebuilding it only if it
   has drifted, e.g. after a VACUUM renumbered rowids);
4. save the manifest: every object's key and SHA-256, so the next run uploads only what changed. A run with
   unchanged OSM data produces identical bytes, so a weekly run uploads only the routes that were edited.
   Delete routes/_manifest.json from the bucket to force a full upload.
"""

import hashlib
import json
import subprocess
import tempfile
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from pathlib import Path
from typing import Literal

from .r2_objects import R2Object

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


def publish(target: Target, objects: list[R2Object], objects_root: Path, import_sql: Path) -> None:
    previous_keys = existing_object_keys(target)
    manifest = {obj.key: _sha256(obj.body) for obj in objects}
    uploaded = read_manifest(target)
    changed = [obj for obj in objects if uploaded.get(obj.key) != manifest[obj.key]]
    print(
        f"Uploading {len(changed)} of {len(objects)} objects to {target.bucket} ({target.name}); the rest are unchanged"
    )
    with ThreadPoolExecutor(target.upload_threads) as pool:
        list(pool.map(lambda obj: put_object(target, obj, objects_root / obj.key), changed))
    print(f"Loading {import_sql.name} into {target.database} ({target.name})")
    _wrangler("d1", "execute", target.database, target.location_flag, "--yes", "--file", str(import_sql.resolve()))
    repair_search_index_if_needed(target)
    stale_keys = sorted(previous_keys - manifest.keys())
    if stale_keys:
        print(f"Deleting {len(stale_keys)} objects of routes that dropped out")
        with ThreadPoolExecutor(target.upload_threads) as pool:
            list(pool.map(lambda key: delete_object(target, key), stale_keys))
    write_manifest(target, manifest)


def repair_search_index_if_needed(target: Target) -> None:
    """routes_fts is kept in step by triggers. Its integrity check fails if it has drifted from routes (its
    external content is keyed on rowid), and only then is it rebuilt: a rebuild rewrites the whole index."""
    try:
        _d1_command(target, "INSERT INTO routes_fts (routes_fts) VALUES ('integrity-check')")
    except RuntimeError:
        print("Name search index had drifted from routes; rebuilding it")
        _d1_command(target, "INSERT INTO routes_fts (routes_fts) VALUES ('rebuild')")


def _d1_command(target: Target, sql: str) -> str:
    return _wrangler("d1", "execute", target.database, target.location_flag, "--json", "--command", sql, capture=True)


def read_manifest(target: Target) -> dict[str, str]:
    """Key → SHA-256 of the objects the last successful run uploaded. Empty (upload everything) if there's none."""
    try:
        body = _wrangler(
            "r2", "object", "get", f"{target.bucket}/{MANIFEST_KEY}", target.location_flag, "--pipe", capture=True
        )
        return json.loads(body)
    except (RuntimeError, json.JSONDecodeError):
        return {}


def write_manifest(target: Target, manifest: dict[str, str]) -> None:
    with tempfile.TemporaryDirectory() as directory:
        path = Path(directory) / "manifest.json"
        body = json.dumps(manifest, sort_keys=True).encode()
        path.write_bytes(body)
        put_object(target, R2Object(MANIFEST_KEY, "application/json", body), path)


def _sha256(body: bytes) -> str:
    return hashlib.sha256(body).hexdigest()


def existing_object_keys(target: Target) -> set[str]:
    """R2 keys of the routes already loaded. The database is the index: R2 holds nothing else under routes/
    except the manifest."""
    output = _d1_command(target, "SELECT geometry_key, profile_key FROM routes")
    rows = json.loads(output)[0]["results"]
    return {key for row in rows for key in (row["geometry_key"], row["profile_key"])}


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
