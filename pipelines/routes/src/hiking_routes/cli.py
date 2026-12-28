"""`uv run routes-import --config pilot-routes.json --target local|preview|production|seed`

`seed` writes the run to fixtures/seed/routes/ (or --seed-dir) for the app's loaders instead of loading it.
"""

import argparse
import os
from pathlib import Path

from .config import load_run_config
from .importer import build_run, write_run_files
from .publish import TARGETS, publish
from .seed import DEFAULT_SEED_DIR, write_seed

DEFAULT_CACHE_DIR = Path(os.environ.get("HIKING_DATA_CACHE", Path.home() / ".cache" / "hiking-data"))


def main() -> None:
    parser = argparse.ArgumentParser(description="Import the configured routes into core.routes and R2.")
    parser.add_argument("--config", type=Path, required=True, help="run config, e.g. pilot-routes.json")
    parser.add_argument("--target", choices=[*TARGETS, "seed"], required=True, help="where to load the run")
    parser.add_argument(
        "--cache-dir",
        type=Path,
        default=DEFAULT_CACHE_DIR,
        help="downloads and work files (default: $HIKING_DATA_CACHE or ~/.cache/hiking-data)",
    )
    parser.add_argument("--seed-dir", type=Path, default=DEFAULT_SEED_DIR, help="where --target seed writes")
    arguments = parser.parse_args()

    output = build_run(load_run_config(arguments.config), arguments.cache_dir)
    if arguments.target == "seed":
        write_seed(output, arguments.seed_dir)
        print(f"Wrote {len(output.rows)} rows to {arguments.seed_dir}")
        return
    files = write_run_files(output, arguments.cache_dir / "work" / "routes-import")
    publish(TARGETS[arguments.target], output.objects, files.objects_root, files.import_sql)
    print(f"Imported {len(output.rows)} rows into {arguments.target}")
