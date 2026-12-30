"""places-import: build the countries' places from their OSM extracts and write what changed to D1."""

import argparse
from collections import Counter
from datetime import UTC, datetime

from .categories import CATEGORIES
from .countries import COUNTRIES, Country
from .country_extract import (
    CACHE_DIR,
    cut_corridor_trails,
    download_region_extract,
    filter_to_places_and_boundary,
    region_source,
)
from .d1 import PlacesDatabase, Target, places_database
from .diff import PlacesDiff
from .extract import extract_places
from .load import DEFAULT_MAX_ROWS_WRITTEN, LoadReport, load_places
from .place import Place
from .schedule import LATEST_RUN_SQL, why_due
from .sql import ImportRun


def main(argv: list[str] | None = None) -> None:
    arguments = _parse_arguments(argv)
    countries = [country for code, country in COUNTRIES.items() if code in arguments.country]
    started_at = datetime.now(UTC)
    database = places_database(arguments.target)
    source = run_source(countries)
    if arguments.only_if_due:
        reason = why_due(_latest_run(database), source, now=started_at)
        if reason is None:
            print("The places are caught up and the weekly import isn't due yet: nothing to do.")
            return
        print(f"Importing: {reason}.")

    places, source_timestamp = extract_countries(countries, delete_extracts=arguments.delete_extracts)
    print(f"Comparing {len(places):,} places in {', '.join(c.code for c in countries)} with {database}")
    run = ImportRun(
        source=source,
        source_timestamp=source_timestamp,
        started_at=started_at.strftime("%Y-%m-%dT%H:%M:%SZ"),
        countries=tuple(country.code for country in countries),
    )
    report = load_places(
        database,
        places,
        run,
        work_dir=CACHE_DIR / "work" / "places-sql",
        max_rows_written=arguments.max_rows_written,
        allow_shrink=arguments.allow_shrink,
        dry_run=arguments.dry_run,
    )
    print_summary(places, report)


def run_source(countries: list[Country]) -> str:
    """The run's provenance: every extract it reads, in order."""
    return " + ".join(region_source(region) for country in countries for region in country.geofabrik_regions)


def extract_countries(countries: list[Country], *, delete_extracts: bool = False) -> tuple[list[Place], str | None]:
    """Every country's places, and when the oldest extract's data was cut. A place in two countries' extracts
    (they overlap a little at borders) belongs to the first, so ownership doesn't change from run to run.
    delete_extracts deletes each download once it's cut down, so 22 US states never fill a runner's disk."""
    places_by_id: dict[str, Place] = {}
    timestamps = []
    for country in countries:
        paths, trail_paths = [], []
        for region in country.geofabrik_regions:
            extract = download_region_extract(region)
            print(f"Extract: {extract.path} (OSM data up to {extract.source_timestamp or 'an unknown time'})")
            timestamps.append(extract.source_timestamp)
            paths.append(filter_to_places_and_boundary(extract, country))
            if country.corridor:
                trail_paths.append(cut_corridor_trails(extract, country.corridor))
            if delete_extracts:
                extract.path.unlink()
        country_places = extract_places(paths, country, trail_paths)
        print(f"{country.code}: {len(country_places):,} places")
        for place in country_places:
            places_by_id.setdefault(place.id, place)
    known_timestamps = [timestamp for timestamp in timestamps if timestamp]
    oldest = min(known_timestamps) if len(known_timestamps) == len(timestamps) else None
    return sorted(places_by_id.values(), key=lambda place: place.id), oldest


def _latest_run(database: PlacesDatabase) -> dict | None:
    rows = database.query(LATEST_RUN_SQL)
    return rows[0] if rows else None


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
    parser.add_argument(
        "--country",
        required=True,
        action="append",
        choices=list(COUNTRIES),
        help="a country to import (repeat for several); one run owns all of their rows",
    )
    parser.add_argument("--target", required=True, type=Target, choices=list(Target))
    parser.add_argument(
        "--max-rows-written",
        type=int,
        default=DEFAULT_MAX_ROWS_WRITTEN,
        help="stop once the changes written would cost about this many D1 rows written (default %(default)s); "
        "the next run carries on",
    )
    parser.add_argument("--dry-run", action="store_true", help="print what would change, without writing anything")
    parser.add_argument(
        "--delete-extracts",
        action="store_true",
        help="delete each downloaded extract once it's cut down (saves disk on CI; the next run downloads it again)",
    )
    parser.add_argument(
        "--only-if-due",
        action="store_true",
        help="skip the run if the last one finished everything less than a week ago (for the daily schedule)",
    )
    parser.add_argument(
        "--allow-shrink", action="store_true", help="load a run even if it deletes over 20%% of the live places"
    )
    return parser.parse_args(argv)
