"""Loading a run into a places database: only what changed is written, within a budget, and every run is recorded."""

import json

import pytest

from hiking_places.load import LoadRefusedError, load_places
from hiking_places.place import Place
from hiking_places.sql import ImportRun
from tests.sqlite_database import SqlitePlacesDatabase

FIRST_RUN = "2026-12-28T10:00:00Z"
NEXT_RUN = "2026-12-29T10:00:00Z"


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
        "country": "gb",
    }
    return Place(**(fields | changes))


@pytest.fixture
def database(tmp_path):
    return SqlitePlacesDatabase(tmp_path / "places.sqlite")


@pytest.fixture
def load(database, tmp_path):
    def run(places, started_at=FIRST_RUN, countries=("gb",), **options):
        import_run = ImportRun(
            source="geofabrik:europe/united-kingdom",
            source_timestamp="2026-12-27T21:21:36Z",
            started_at=started_at,
            countries=countries,
        )
        return load_places(database, places, import_run, tmp_path / "sql", **options)

    return run


def live_places(database) -> dict[str, dict]:
    return {row["id"]: row for row in database.query("SELECT * FROM places")}


def recorded_runs(database) -> list[tuple[str, int, int]]:
    rows = database.query("SELECT status, row_count, pending_changes FROM import_runs ORDER BY id")
    return [(row["status"], row["row_count"], row["pending_changes"]) for row in rows]


def test_a_place_is_stored_with_every_column(database, load):
    load([a_place(1, website="https://bell.example", attributes={"real_ale": "yes", "food": 'Chef\'s "special"'})])

    row = live_places(database)["osm:node:1"]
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
        "imported_at": FIRST_RUN,
        "source_updated_at": "2026-01-01T00:00:00Z",
        "country": "gb",
    }
    assert json.loads(row["attributes"]) == {"real_ale": "yes", "food": 'Chef\'s "special"'}


def test_names_with_quotes_and_unicode_survive_the_round_trip_and_read_back_as_unchanged(database, load):
    awkward_names = ["Tafarn y Llew Coch's 'Snug'; DROP TABLE places; --", "Caffè Nero ☕", "Stray\x00NUL"]
    places = [a_place(n, name=name) for n, name in enumerate(awkward_names)]
    load(places)

    assert {row["name"] for row in live_places(database).values()} == {*awkward_names[:2], "StrayNUL"}
    assert load(places, started_at=NEXT_RUN).diff.changes == 0


def test_an_unchanged_extract_writes_nothing_but_the_run_record(database, load):
    load([a_place(1, attributes={"food": "yes", "fee": "no"}), a_place(2), a_place(3)])
    rows_changed_before = database.rows_changed

    report = load([a_place(1, attributes={"fee": "no", "food": "yes"}), a_place(2), a_place(3)], started_at=NEXT_RUN)

    assert report.diff.changes == 0
    assert database.rows_changed - rows_changed_before == 1
    assert {row["imported_at"] for row in live_places(database).values()} == {FIRST_RUN}
    assert recorded_runs(database)[-1] == ("succeeded", 3, 0)


def test_a_renamed_place_is_one_update_and_only_it_gets_a_new_imported_at(database, load):
    load([a_place(1), a_place(2), a_place(3)])

    report = load([a_place(1), a_place(2, name="The Bell Inn"), a_place(3)], started_at=NEXT_RUN)

    assert ([place.id for place in report.diff.updates], report.diff.changes) == (["osm:node:2"], 1)
    rows = live_places(database)
    assert (rows["osm:node:2"]["name"], rows["osm:node:2"]["imported_at"]) == ("The Bell Inn", NEXT_RUN)
    assert rows["osm:node:1"]["imported_at"] == rows["osm:node:3"]["imported_at"] == FIRST_RUN


def test_a_place_edited_in_osm_is_updated_even_if_only_its_edit_time_changed(database, load):
    load([a_place(1)])

    report = load([a_place(1, source_updated_at="2026-12-28T09:00:00Z")], started_at=NEXT_RUN)

    assert len(report.diff.updates) == 1
    assert live_places(database)["osm:node:1"]["source_updated_at"] == "2026-12-28T09:00:00Z"


def test_a_removed_place_is_one_delete(database, load):
    load([a_place(n) for n in range(1, 6)])

    report = load([a_place(n) for n in range(1, 5)], started_at=NEXT_RUN)

    assert (report.diff.deletes, report.diff.changes) == (["osm:node:5"], 1)
    assert sorted(live_places(database)) == [f"osm:node:{n}" for n in range(1, 5)]


def test_a_new_place_is_one_insert(database, load):
    load([a_place(1)])

    report = load([a_place(1), a_place(2, category="cafe", name="Hilltop Cafe")], started_at=NEXT_RUN)

    assert ([place.id for place in report.diff.inserts], report.diff.changes) == (["osm:node:2"], 1)
    assert live_places(database)["osm:node:2"]["imported_at"] == NEXT_RUN


def test_a_diff_over_the_budget_is_applied_in_order_as_far_as_it_fits_and_the_next_run_finishes_it(database, load):
    load([a_place(n) for n in range(1, 11)])
    changed = [a_place(2, name="The Bell Inn"), *(a_place(n) for n in range(3, 13))]  # 1 deleted, 2 renamed, 2 new
    room_for_two_changes = 2 * 3 + 2  # two changes and the run record, at the documented estimate

    first = load(changed, started_at=NEXT_RUN, max_rows_written=room_for_two_changes)

    assert (first.status, first.pending_changes) == ("partial", 2)
    assert sorted(live_places(database)) == sorted(f"osm:node:{n}" for n in range(2, 11))  # the delete went first
    assert live_places(database)["osm:node:2"]["name"] == "The Bell Inn"  # then the update
    assert recorded_runs(database)[-1] == ("partial", 9, 2)

    second = load(changed, started_at="2026-12-30T10:00:00Z", max_rows_written=room_for_two_changes)

    assert (second.status, second.diff.changes, second.pending_changes) == ("succeeded", 2, 0)
    assert sorted(live_places(database)) == sorted(f"osm:node:{n}" for n in range(2, 13))
    assert recorded_runs(database)[-1] == ("succeeded", 11, 0)


def test_a_run_deleting_over_a_fifth_of_the_live_places_is_refused_unless_allowed(database, load):
    load([a_place(n) for n in range(10)])
    runs_before = recorded_runs(database)

    load([a_place(n) for n in range(8)], started_at=NEXT_RUN)  # exactly a fifth is fine
    with pytest.raises(LoadRefusedError):
        load([a_place(n) for n in range(5)], started_at=NEXT_RUN)
    assert len(live_places(database)) == 8
    assert len(recorded_runs(database)) == len(runs_before) + 1

    load([a_place(n) for n in range(5)], started_at=NEXT_RUN, allow_shrink=True)
    assert len(live_places(database)) == 5


def test_a_dry_run_reports_the_diff_and_its_cost_without_writing(database, load):
    load([a_place(n) for n in range(1, 4)])
    rows_changed_before = database.rows_changed

    report = load([a_place(1, name="The Bell Inn"), a_place(2), a_place(4)], started_at=NEXT_RUN, dry_run=True)

    assert (len(report.diff.deletes), len(report.diff.updates), len(report.diff.inserts)) == (1, 1, 1)
    assert report.diff.estimated_rows_written == 3 * 3 + 2
    assert report.dry_run
    assert database.rows_changed == rows_changed_before


def test_a_country_with_its_own_index_counts_one_more_row_written_for_each_change(database, load):
    report = load([a_place(n, country="us") for n in range(1, 4)], countries=("us",), dry_run=True)

    assert report.diff.estimated_rows_written == 3 * 4 + 2


def test_each_run_is_recorded_with_its_source(database, load):
    load([a_place(1), a_place(2, category="cafe")])

    [run] = database.query("SELECT * FROM import_runs")
    assert run["dataset"] == "places"
    assert run["source"] == "geofabrik:europe/united-kingdom"
    assert run["source_timestamp"] == "2026-12-27T21:21:36Z"
    assert run["started_at"] == FIRST_RUN
    assert run["finished_at"] >= run["started_at"]
    assert (run["row_count"], run["status"], run["pending_changes"]) == (2, "succeeded", 0)


def test_a_large_diff_is_split_into_statements_and_files_within_d1_limits(database, load):
    long_description = "Lovely views over the Downs. " * 30
    places = [a_place(n, name=f"Place {n}", attributes={"description": long_description}) for n in range(20_000)]
    load(places, max_rows_written=1_000_000)
    files_before = len(database.executed_files)

    renamed = [a_place(n, name=f"Place {n}!", attributes={"description": long_description}) for n in range(20_000)]
    report = load(renamed, started_at=NEXT_RUN, max_rows_written=1_000_000)

    assert (len(report.diff.updates), report.status) == (20_000, "succeeded")
    assert len(database.executed_files) - files_before > 1
    assert {row["name"][-1] for row in live_places(database).values()} == {"!"}


def test_a_run_reads_changes_and_deletes_only_the_places_of_its_own_countries(database, load):
    load([a_place(1), a_place(2)])
    spanish = [a_place(osm_id, "hostel", "Albergue de Peregrinos", country="es") for osm_id in range(10, 16)]
    load(spanish, countries=("es",))
    uk_rows_before = {id: row for id, row in live_places(database).items() if row["country"] == "gb"}

    report = load(spanish[:-1], started_at=NEXT_RUN, countries=("es",))

    assert report.live_rows == 6  # only the Spanish places were read
    assert report.diff.deletes == ["osm:node:15"]
    live = live_places(database)
    assert len(live) == 2 + 5 and "osm:node:15" not in live
    assert {id: row for id, row in live.items() if row["country"] == "gb"} == uk_rows_before


def test_one_run_can_load_several_countries(database, load):
    report = load([a_place(1), a_place(10, "hostel", country="es")], countries=("gb", "es"))

    assert report.status == "succeeded"
    assert {row["country"] for row in live_places(database).values()} == {"gb", "es"}


def test_places_stored_before_countries_existed_belong_to_the_uk(database, load):
    database.connection.execute(
        "INSERT INTO places (id, source, source_ref, category, name, lat, lon, imported_at, source_updated_at) "
        "VALUES ('osm:node:1', 'osm', 'node:1', 'pub', 'The Bell', 51.0, -0.5, ?, '2026-01-01T00:00:00Z')",
        (FIRST_RUN,),
    )

    report = load([a_place(1)], started_at=NEXT_RUN)

    assert live_places(database)["osm:node:1"]["country"] == "gb"
    assert report.diff.changes == 0


def test_a_run_refuses_places_outside_its_countries(load):
    with pytest.raises(ValueError, match="outside its countries"):
        load([a_place(10, country="es")])


def test_per_country_shrink_guard_refuses_dropping_a_small_country_even_when_total_deletes_are_under_20_percent(
    database, load
):
    uk = [a_place(n, country="gb") for n in range(1, 21)]
    portugal = [a_place(100 + n, "hostel", "Albergue", country="pt") for n in range(1, 3)]
    load(uk + portugal, countries=("gb", "pt"))

    # Dropping all 2 Portuguese places is 100% of pt, even though only 2/22 (9%) overall.
    with pytest.raises(LoadRefusedError, match=r"pt \(2 of 2\)"):
        load(uk, started_at=NEXT_RUN, countries=("gb", "pt"))
    assert {row["country"] for row in live_places(database).values()} == {"gb", "pt"}

    load(uk, started_at=NEXT_RUN, countries=("gb", "pt"), allow_shrink=True)
    assert {row["country"] for row in live_places(database).values()} == {"gb"}


def test_a_single_country_run_never_steals_a_border_place_owned_by_another_country(database, load):
    border_es = a_place(99, "hostel", "Refugio Español", country="es")
    load([border_es], countries=("es",))

    # A single-country France run encounters the same OSM border node in its overlapping regional extract.
    border_fr = a_place(99, "hostel", "Refuge Français", country="fr")
    french_only = a_place(100, "hostel", "Gîte d'Étape", country="fr")
    load([border_fr, french_only], started_at=NEXT_RUN, countries=("fr",))

    live = live_places(database)
    assert (live["osm:node:99"]["country"], live["osm:node:99"]["name"]) == ("es", "Refugio Español")
    assert (live["osm:node:100"]["country"], live["osm:node:100"]["name"]) == ("fr", "Gîte d'Étape")


def test_non_finite_coordinates_and_oversized_places_are_rejected(load):
    with pytest.raises(ValueError, match="Can't store"):
        load([a_place(1, lat=float("nan"))])
    with pytest.raises(ValueError, match="Can't store"):
        load([a_place(2, lon=float("inf"))])

    huge = a_place(3, attributes={"description": "x" * 100_000})
    with pytest.raises(ValueError, match=r"over the .* limit"):
        load([huge])
