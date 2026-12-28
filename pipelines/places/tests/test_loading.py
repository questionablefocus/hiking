"""Loading a run into a places database: idempotent, never half-empty, within D1's limits, and recorded."""

import json

import pytest

from hiking_places.load import LoadRefusedError, load_places, stage_places
from hiking_places.place import Place
from hiking_places.sql import ImportRun
from tests.sqlite_database import SqlitePlacesDatabase


def a_place(osm_id: int, category: str = "pub", name: str | None = "The Bell", **changes) -> Place:
    fields = {
        "id": f"osm:node:{osm_id}",
        "source": "osm",
        "source_ref": f"node:{osm_id}",
        "category": category,
        "name": name,
        "lat": 51.0,
        "lon": -0.5,
        "website": None,
        "attributes": {},
        "source_updated_at": "2026-01-01T00:00:00Z",
    }
    return Place(**(fields | changes))


def a_run(started_at: str = "2026-12-28T10:00:00Z") -> ImportRun:
    return ImportRun(
        source="geofabrik:europe/united-kingdom", source_timestamp="2026-12-27T21:21:36Z", started_at=started_at
    )


@pytest.fixture
def database(tmp_path):
    return SqlitePlacesDatabase(tmp_path / "places.sqlite")


@pytest.fixture
def load(database, tmp_path):
    def run(places, started_at="2026-12-28T10:00:00Z", **options):
        return load_places(database, places, a_run(started_at), tmp_path / "sql", **options)

    return run


def test_a_run_is_stored_with_every_column(database, load):
    load([a_place(1, website="https://bell.example", attributes={"real_ale": "yes", "food": 'Chef\'s "special"'})])

    [row] = database.query("SELECT * FROM places")
    assert row == {
        "id": "osm:node:1",
        "source": "osm",
        "source_ref": "node:1",
        "category": "pub",
        "name": "The Bell",
        "lat": 51.0,
        "lon": -0.5,
        "website": "https://bell.example",
        "attributes": row["attributes"],
        "imported_at": "2026-12-28T10:00:00Z",
        "source_updated_at": "2026-01-01T00:00:00Z",
    }
    assert json.loads(row["attributes"]) == {"real_ale": "yes", "food": 'Chef\'s "special"'}


def test_names_with_quotes_and_unicode_survive_the_round_trip(database, load):
    load([a_place(1, name="Tafarn y Llew Coch's 'Snug'; DROP TABLE places; --"), a_place(2, name="Caffè Nero ☕")])

    assert {row["name"] for row in database.query("SELECT name FROM places")} == {
        "Tafarn y Llew Coch's 'Snug'; DROP TABLE places; --",
        "Caffè Nero ☕",
    }


def test_rerunning_updates_changed_places_and_removes_ones_no_longer_seen(database, load):
    load([a_place(1), a_place(2), a_place(3)])

    load([a_place(1, name="The Bell Inn"), a_place(2), a_place(4)], started_at="2026-12-29T10:00:00Z")

    rows = database.query("SELECT id, name, imported_at FROM places ORDER BY id")
    assert [(row["id"], row["name"]) for row in rows] == [
        ("osm:node:1", "The Bell Inn"),
        ("osm:node:2", "The Bell"),
        ("osm:node:4", "The Bell"),
    ]
    assert {row["imported_at"] for row in rows} == {"2026-12-29T10:00:00Z"}


def test_the_live_table_is_untouched_until_the_whole_run_is_staged(database, load, tmp_path):
    load([a_place(1), a_place(2)])

    stage_places(database, [a_place(3)], a_run(), tmp_path / "sql")

    assert [row["id"] for row in database.query("SELECT id FROM places ORDER BY id")] == ["osm:node:1", "osm:node:2"]


def test_a_run_much_smaller_than_the_live_table_is_refused_unless_allowed(database, load):
    load([a_place(n) for n in range(10)])

    with pytest.raises(LoadRefusedError):
        load([a_place(1)])
    assert database.query("SELECT COUNT(*) AS n FROM places") == [{"n": 10}]

    load([a_place(1)], allow_shrink=True)
    assert database.query("SELECT COUNT(*) AS n FROM places") == [{"n": 1}]


def test_each_successful_run_is_recorded_with_its_source(database, load):
    load([a_place(1), a_place(2, category="cafe")])

    [run] = database.query("SELECT * FROM import_runs")
    assert run["dataset"] == "places"
    assert run["source"] == "geofabrik:europe/united-kingdom"
    assert run["source_timestamp"] == "2026-12-27T21:21:36Z"
    assert run["started_at"] == "2026-12-28T10:00:00Z"
    assert run["finished_at"] >= run["started_at"]
    assert (run["row_count"], run["status"]) == (2, "succeeded")


def test_a_large_run_is_split_into_statements_and_files_within_d1_limits(database, load):
    long_description = "Lovely views over the Downs. " * 30
    places = [a_place(n, name=f"Place {n}", attributes={"description": long_description}) for n in range(20_000)]

    counts = load(places)

    assert counts == {"pub": 20_000}
    assert len([name for name in database.executed_files if name.startswith("staging-")]) > 1
    assert database.query("SELECT COUNT(*) AS n FROM places_staging") == [{"n": 0}]
