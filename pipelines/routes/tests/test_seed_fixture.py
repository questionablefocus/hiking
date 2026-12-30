"""The committed seed (fixtures/seed/routes/) matches core.routes and the documented object formats."""

import json

import pytest

from hiking_routes.overview import CURRENT_OVERVIEW_KEY, build_overview
from hiking_routes.route_rows import RouteRow
from hiking_routes.seed import DEFAULT_SEED_DIR

from .core_database import migrated_core_database
from .seed_data import SEED_ROWS, seed_object, seed_objects

ROWS = json.loads((DEFAULT_SEED_DIR / "routes.json").read_text())


def test_every_row_loads_into_core_routes_as_it_is():
    database = migrated_core_database()
    columns = RouteRow.columns()

    database.executemany(
        f"INSERT INTO routes ({', '.join(columns)}) VALUES ({', '.join('?' * len(columns))})",
        [[row[column] for column in columns] for row in ROWS],
    )

    kinds = {row["kind"]: row["n"] for row in database.execute("SELECT kind, count(*) AS n FROM routes GROUP BY kind")}
    assert kinds == {"route": 9, "stage": 74, "variant": 16}


def test_every_row_has_its_geometry_and_profile():
    for row in ROWS:
        geometry = json.loads((DEFAULT_SEED_DIR / "r2" / row["geometry_key"]).read_text())
        profile = json.loads((DEFAULT_SEED_DIR / "r2" / row["profile_key"]).read_text())
        assert geometry["id"] == profile["route_id"] == row["id"]
        assert len(geometry["geometry"]["coordinates"]) == row["piece_count"]
        assert len(profile["distances_m"]) == len(profile["elevations_m"])
        assert abs(profile["distances_m"][-1] - row["distance_m"]) <= 1 + len(profile["piece_starts"])


def test_the_overview_is_the_one_the_import_makes_of_these_routes():
    overview = build_overview(SEED_ROWS, seed_objects())
    current = json.loads((DEFAULT_SEED_DIR / "r2" / CURRENT_OVERVIEW_KEY).read_text())

    assert current["routes"] == overview.routes.key
    assert seed_object(current["routes"]) == overview.routes.body
    assert current["walkingTimes"] == overview.walking_times.key
    assert seed_object(current["walkingTimes"]) == overview.walking_times.body
    # Projections differ in the last digit between platforms (the seed is made on macOS, CI runs on Linux), so the
    # lines are compared to within their rounding rather than byte for byte.
    committed = json.loads(seed_object(current["lines"]))["features"]
    made = json.loads(overview.lines.body)["features"]
    assert [feature["properties"] for feature in committed] == [feature["properties"] for feature in made]
    for committed_feature, made_feature in zip(committed, made, strict=True):
        for committed_piece, made_piece in zip(
            committed_feature["geometry"]["coordinates"], made_feature["geometry"]["coordinates"], strict=True
        ):
            for end in (0, -1):
                assert committed_piece[end] == pytest.approx(made_piece[end], abs=2e-4)
