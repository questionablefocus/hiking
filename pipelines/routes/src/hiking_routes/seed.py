"""Seed data for the app's dev, test and preview loaders: a run written to a folder instead of D1 and R2.

routes.json holds the core.routes rows exactly as stored (JSON columns as JSON text, roundtrip as 0 or 1), and
r2/ holds the objects laid out by their keys, including the overview the app browses from (overview.py).
Format: fixtures/seed/routes/README.md.
"""

import json
import shutil
from dataclasses import asdict
from pathlib import Path

from .importer import RunOutput
from .overview import OverviewPointer, build_overview
from .publish import REPO_ROOT
from .r2_objects import write_objects

DEFAULT_SEED_DIR = REPO_ROOT / "fixtures" / "seed" / "routes"


def write_seed(output: RunOutput, seed_dir: Path) -> None:
    objects_root = seed_dir / "r2"
    shutil.rmtree(objects_root, ignore_errors=True)  # routes that dropped out leave nothing behind
    overview = build_overview(output.rows, {obj.key: obj.body for obj in output.objects})
    pointer = OverviewPointer(overview.keys)
    write_objects([*output.objects, overview.routes, overview.lines, pointer.to_object()], objects_root)
    rows = [asdict(row) for row in output.rows]
    (seed_dir / "routes.json").write_text(json.dumps(rows, indent=2, ensure_ascii=False) + "\n")
