"""`uv run routes-import --config pilot-routes.json --target local|preview|production|seed`

Imports every route in the config's networks, with the config's routes as overrides. `seed` writes just the
configured routes to fixtures/seed/routes/ (or --seed-dir) for the app's loaders instead of loading them.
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
    parser.add_argument(
        "--configured-only",
        action="store_true",
        help="import only the routes the config lists (the pilot), not every route in its networks; implied by seed",
    )
    arguments = parser.parse_args()

    discover = not (arguments.configured_only or arguments.target == "seed")
    output = build_run(load_run_config(arguments.config), arguments.cache_dir, discover=discover)
    if arguments.target == "seed":
        write_seed(output, arguments.seed_dir)
        print(f"Wrote {len(output.rows)} rows to {arguments.seed_dir}")
        return
    files = write_run_files(output, arguments.cache_dir / "work" / "routes-import")
    print(f"Quality report: {files.quality_report}")
    publish(TARGETS[arguments.target], output.objects, files.objects_root, files.import_sql)
    print(f"Imported {len(output.rows)} rows into {arguments.target}")
    add_to_github_step_summary(files.quality_report.read_text())


def add_to_github_step_summary(markdown: str) -> None:
    """In GitHub Actions, show the quality report on the run's summary page."""
    summary = os.environ.get("GITHUB_STEP_SUMMARY")
    if summary:
        with open(summary, "a") as file:
            file.write(markdown)
