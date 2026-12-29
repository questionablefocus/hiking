"""How big a places-<cc> database would be, and how long its first load takes on the free plan.

uv run --project pipelines/places python -I data-spike/d5/places_volume.py \
    <cc> <geofabrik-region> <extract.osm.pbf> <out.json>

Runs the production extraction (categories, centroids, boundary clip, duplicate merge) on a whole-country extract,
then loads the places into SQLite with the real migrations/places-gb schema, once with every category and once with
places to stay plus water only (PLAN Q35), and reports rows, database size and the days a first load needs.
"""

import json
import math
import sqlite3
import sys
import tempfile
import time
from collections import Counter
from pathlib import Path

from hiking_places.countries import Country
from hiking_places.country_extract import filter_to_places_and_boundary, local_country_extract
from hiking_places.d1 import REPO_ROOT
from hiking_places.dedupe import merge_duplicates
from hiking_places.extract import CountryBoundaryMissingError, extract_places
from hiking_places.osm_reader import read_places_and_boundary
from hiking_places.place import Place
from hiking_places.sql import PLACE_COLUMNS, stored_values

MIGRATIONS = REPO_ROOT / "migrations" / "places-gb"
STAY_AND_WATER = {"campsite", "bothy", "hut", "hostel", "guesthouse", "hotel", "water"}
ROWS_WRITTEN_PER_INSERT = 3  # the row, its primary key and its (category, lat, lon) index entry (pipelines/places)
DAILY_PLACES_BUDGET = 40_000


def database_size_bytes(places: list[Place]) -> int:
    with tempfile.TemporaryDirectory() as directory:
        path = Path(directory) / "places.sqlite"
        connection = sqlite3.connect(path)
        for migration in sorted(MIGRATIONS.glob("*.sql")):
            connection.executescript(migration.read_text())
        placeholders = ", ".join("?" for _ in PLACE_COLUMNS)
        rows = [
            tuple({**stored_values(place), "imported_at": "2026-12-29T00:00:00Z"}[column] for column in PLACE_COLUMNS)
            for place in places
        ]
        connection.executemany(f"INSERT INTO places ({', '.join(PLACE_COLUMNS)}) VALUES ({placeholders})", rows)
        connection.commit()
        connection.execute("VACUUM")
        connection.close()
        return path.stat().st_size


def scenario(places: list[Place]) -> dict:
    rows_written = len(places) * ROWS_WRITTEN_PER_INSERT
    return {
        "rows": len(places),
        "size_mb": round(database_size_bytes(places) / 1e6, 1),
        "first_load_rows_written": rows_written,
        "days_at_40k": math.ceil(rows_written / DAILY_PLACES_BUDGET),
    }


def main() -> None:
    code, region, extract_path, out = sys.argv[1:]
    country = Country(code=code, geofabrik_region=region)
    started = time.monotonic()
    extract = local_country_extract(country, Path(extract_path))
    filtered = filter_to_places_and_boundary(extract, country)
    unclipped = merge_duplicates(read_places_and_boundary(filtered, country).places)
    try:
        places, clipped = extract_places(filtered, country), True
    except CountryBoundaryMissingError:  # e.g. Spain: maritime boundary ways lie outside the extract
        places, clipped = unclipped, False
    seconds = round(time.monotonic() - started)
    stays_and_water = [place for place in places if place.category in STAY_AND_WATER]
    result = {
        "country": code,
        "extract_mb": round(Path(extract_path).stat().st_size / 1e6),
        "extraction_seconds": seconds,
        "clipped_to_boundary": clipped,
        "removed_by_clip": len(unclipped) - len(places),
        "by_category": dict(Counter(place.category for place in places).most_common()),
        "all_categories": scenario(places),
        "stay_and_water": scenario(stays_and_water),
        "stays_with_website": sum(bool(p.website) for p in stays_and_water if p.category != "water"),
        "stays": sum(p.category != "water" for p in stays_and_water),
    }
    Path(out).write_text(json.dumps(result, indent=1))
    print(json.dumps(result))


if __name__ == "__main__":
    main()
