"""`uv run routes-import --config pilot-routes.json --target local|preview|production|seed`

Imports every route in the config's networks, with the config's routes as overrides. `seed` writes just the
configured routes to fixtures/seed/routes/ (or --seed-dir) for the app's loaders instead of loading them.
"""

import argparse
import os
from pathlib import Path

from .config import load_run_config
from .d1_diff import describe
from .d1_import import DEFAULT_MAX_ROWS_WRITTEN, ImportBatch
from .importer import build_run, write_run_files
from .publish import TARGETS, RunToPublish, publish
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
    parser.add_argument(
        "--max-rows-written",
        type=int,
        default=DEFAULT_MAX_ROWS_WRITTEN,
        help=f"D1 rows-written budget (default {DEFAULT_MAX_ROWS_WRITTEN:,}); changes over it wait for the next run",
    )
    parser.add_argument(
        "--dry-run", action="store_true", help="read the live data and report the changes, write nothing"
    )
    parser.add_argument(
        "--allow-shrink",
        action="store_true",
        help="load a run even if it deletes over 20%% of a country's live routes",
    )
    arguments = parser.parse_args()

    discover = not (arguments.configured_only or arguments.target == "seed")
    config = load_run_config(arguments.config)
    output = build_run(config, arguments.cache_dir, discover=discover)
    if arguments.target == "seed":
        write_seed(output, arguments.seed_dir)
        print(f"Wrote {len(output.rows)} rows to {arguments.seed_dir}")
        return
    work_dir = arguments.cache_dir / "work" / "routes-import"
    files = write_run_files(output, work_dir)
    print(f"Quality report: {files.quality_report}")
    run = RunToPublish(
        output.rows, output.objects, files.objects_root, output.provenance, config.countries, output.merged_into
    )
    batch = publish(
        TARGETS[arguments.target],
        run,
        work_dir,
        max_rows_written=arguments.max_rows_written,
        allow_shrink=arguments.allow_shrink,
        dry_run=arguments.dry_run,
    )
    outcome = "Dry run, nothing written" if arguments.dry_run else f"Import {batch.status}"
    print(f"{outcome}: {len(output.rows)} rows in the run ({arguments.target})")
    add_to_github_step_summary(_changes_summary(batch, dry_run=arguments.dry_run) + files.quality_report.read_text())


def _changes_summary(batch: ImportBatch, *, dry_run: bool) -> str:
    heading = "Changes (dry run, not applied)" if dry_run else f"Changes ({batch.status})"
    return f"## {heading}\n\n{describe(batch.applied, batch.pending)}\n\n"


def add_to_github_step_summary(markdown: str) -> None:
    """In GitHub Actions, show the quality report on the run's summary page."""
    summary = os.environ.get("GITHUB_STEP_SUMMARY")
    if summary:
        with open(summary, "a") as file:
            file.write(markdown)
