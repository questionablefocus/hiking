"""places-import: build a country's places from its OSM extract and write what changed to D1."""

import argparse
from collections import Counter
from datetime import UTC, datetime
from pathlib import Path

from .categories import CATEGORIES
from .countries import COUNTRIES
from .country_extract import (
    CACHE_DIR,
    download_country_extract,
    filter_to_places_and_boundary,
    local_country_extract,
)
from .d1 import Target, places_database
from .diff import PlacesDiff
from .extract import extract_places
from .load import DEFAULT_MAX_ROWS_WRITTEN, LoadReport, load_places
from .place import Place
from .sql import ImportRun


def main(argv: list[str] | None = None) -> None:
    arguments = _parse_arguments(argv)
    country = COUNTRIES[arguments.country]
    started_at = datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")

    if arguments.extract:
        extract = local_country_extract(country, arguments.extract)
    else:
        extract = download_country_extract(country)
    print(f"Extract: {extract.path} (OSM data up to {extract.source_timestamp or 'an unknown time'})")
    places = extract_places(filter_to_places_and_boundary(extract, country), country)

    database = places_database(country, arguments.target)
    print(f"Comparing {len(places):,} places with {database}")
    run = ImportRun(
        source=extract.source,
        source_timestamp=extract.source_timestamp,
        started_at=started_at,
        countries=(country.code,),
    )
    report = load_places(
        database,
        places,
        run,
        work_dir=CACHE_DIR / "work" / f"places-{country.code}-sql",
        max_rows_written=arguments.max_rows_written,
        allow_shrink=arguments.allow_shrink,
        dry_run=arguments.dry_run,
    )
    print_summary(places, report)


def print_summary(places: list[Place], report: LoadReport) -> None:
    extracted = Counter(place.category for place in places)
    print(f"\n{'Category':<12} {'Extracted':>10} {'Live before':>12}")
    for category in CATEGORIES:
        print(f"{category:<12} {extracted[category]:>10,} {report.live_by_category[category]:>12,}")
    print(f"{'total':<12} {extracted.total():>10,} {report.live_rows:>12,}")

    print(f"\nChanges: {_describe(report.diff)}.")
    if report.dry_run:
        print_dry_run_outcome(report)
    elif report.status == "partial":
        print(f"Wrote {_describe(report.applied)}, the most the budget allows.")
        print(f"Recorded the run as partial; the next run picks up the other {report.pending_changes:,}.")
    else:
        print("Wrote every change and recorded the run as succeeded.")


def print_dry_run_outcome(report: LoadReport) -> None:
    print("Dry run: nothing written.")
    if report.deletes_too_many_live_places:
        print("A real run would refuse to delete this many live places without --allow-shrink.")
    elif report.status == "partial":
        print(f"A real run would write {_describe(report.applied)} and record a partial run.")


def _describe(diff: PlacesDiff) -> str:
    return (
        f"{len(diff.deletes):,} deletes, {len(diff.updates):,} updates and {len(diff.inserts):,} inserts "
        f"(about {diff.estimated_rows_written:,} D1 rows written, counting index entries and the import_runs row)"
    )


def _parse_arguments(argv: list[str] | None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(prog="places-import", description=__doc__)
    parser.add_argument("--country", required=True, choices=sorted(COUNTRIES))
    parser.add_argument("--target", required=True, type=Target, choices=list(Target))
    parser.add_argument(
        "--extract", type=Path, help="use this .osm.pbf instead of downloading the country's Geofabrik extract"
    )
    parser.add_argument(
        "--max-rows-written",
        type=int,
        default=DEFAULT_MAX_ROWS_WRITTEN,
        help="stop once the changes written would cost about this many D1 rows written (default %(default)s); "
        "the next run carries on",
    )
    parser.add_argument("--dry-run", action="store_true", help="print what would change, without writing anything")
    parser.add_argument(
        "--allow-shrink", action="store_true", help="load a run even if it deletes over 20%% of the live places"
    )
    return parser.parse_args(argv)
