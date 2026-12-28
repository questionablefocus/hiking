"""The committed seed (fixtures/seed/routes/) matches core.routes and the documented object formats."""

import json
import sqlite3

from hiking_routes.route_rows import RouteRow
from hiking_routes.seed import DEFAULT_SEED_DIR

from .test_import_run import MIGRATIONS

ROWS = json.loads((DEFAULT_SEED_DIR / "routes.json").read_text())


def test_every_row_loads_into_core_routes_as_it_is():
    database = sqlite3.connect(":memory:")
    for migration in MIGRATIONS:
        database.executescript(migration.read_text())
    columns = RouteRow.columns()

    database.executemany(
        f"INSERT INTO routes ({', '.join(columns)}) VALUES ({', '.join('?' * len(columns))})",
        [[row[column] for column in columns] for row in ROWS],
    )

    kinds = dict(database.execute("SELECT kind, count(*) FROM routes GROUP BY kind").fetchall())
    assert kinds == {"route": 9, "stage": 74, "variant": 16}


def test_every_row_has_its_geometry_and_profile():
    for row in ROWS:
        geometry = json.loads((DEFAULT_SEED_DIR / "r2" / row["geometry_key"]).read_text())
        profile = json.loads((DEFAULT_SEED_DIR / "r2" / row["profile_key"]).read_text())
        assert geometry["id"] == profile["route_id"] == row["id"]
        assert len(geometry["geometry"]["coordinates"]) == row["piece_count"]
        assert len(profile["distances_m"]) == len(profile["elevations_m"])
        assert abs(profile["distances_m"][-1] - row["distance_m"]) <= 1 + len(profile["piece_starts"])
