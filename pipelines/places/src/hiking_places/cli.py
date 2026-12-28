"""places-import: build a country's places from its OSM extract and load them into D1."""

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
from .extract import extract_places
from .load import load_places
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
    print(f"Loading {len(places):,} places into {database}")
    run = ImportRun(source=extract.source, source_timestamp=extract.source_timestamp, started_at=started_at)
    work_dir = CACHE_DIR / "work" / f"places-{country.code}-sql"
    live_counts = load_places(database, places, run, work_dir, allow_shrink=arguments.allow_shrink)
    print_summary(Counter(place.category for place in places), live_counts)


def print_summary(extracted: dict[str, int], live: dict[str, int]) -> None:
    print(f"\n{'Category':<12} {'Extracted':>10} {'In D1':>10}")
    for category in CATEGORIES:
        print(f"{category:<12} {extracted.get(category, 0):>10,} {live.get(category, 0):>10,}")
    print(f"{'total':<12} {sum(extracted.values()):>10,} {sum(live.values()):>10,}")


def _parse_arguments(argv: list[str] | None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(prog="places-import", description=__doc__)
    parser.add_argument("--country", required=True, choices=sorted(COUNTRIES))
    parser.add_argument("--target", required=True, type=Target, choices=list(Target))
    parser.add_argument(
        "--extract", type=Path, help="use this .osm.pbf instead of downloading the country's Geofabrik extract"
    )
    parser.add_argument(
        "--allow-shrink", action="store_true", help="swap in a run even if it has far fewer places than D1 has now"
    )
    return parser.parse_args(argv)
