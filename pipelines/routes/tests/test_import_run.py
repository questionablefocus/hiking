"""A whole import run: OSM relations and heights in, core.routes rows and R2 objects out.

The generated SQL runs against SQLite with the real migrations/core, the same SQL D1 receives.
"""

import json

import pytest

from hiking_routes.d1_import import Provenance
from hiking_routes.discovery import plan_run
from hiking_routes.importer import measure_families, stitch_families, write_run_files
from hiking_routes.osm_model import load_route_data

from .core_database import migrated_core_database
from .dem_fixtures import write_dem
from .osm_fixtures import ROUTE_ID, OsmFixture, configured_route, run_config


@pytest.fixture
def database():
    return migrated_core_database()


@pytest.fixture
def sampler(tmp_path):
    return write_dem(tmp_path / "dem.tif", lambda lons: 100 + 10_000 * lons)  # climbs 100 m west to east


def osm_for_test_way() -> OsmFixture:
    """Test Way: a superroute of two stages, west to east, with a high-route variant."""
    osm = OsmFixture()
    osm.path_along(10, 100, [0.000, 0.005], sac_scale="hiking", surface="gravel")
    osm.path_along(11, 200, [0.005, 0.008, 0.010], sac_scale="mountain_hiking")
    osm.node(400, 0.0065, 51.001)
    osm.way(20, [osm.ways[10][0][1], 400, osm.ways[11][0][1]])
    osm.relation(2, [("w", 10, "")], type="route", name="Test Way (West)")
    osm.relation(3, [("w", 11, "")], type="route", name="Test Way (East)")
    osm.relation(4, [("w", 20, "")], type="route", name="Test Way High Route")
    osm.relation(
        ROUTE_ID,
        [("r", 2, ""), ("r", 3, ""), ("r", 4, "alternative")],
        type="superroute",
        route="hiking",
        network="nwn",
        name="Test Way",
        ref="TW",
        distance="0.7 km",
        operator="Test Trails",
    )
    return osm


def run_import(osm: OsmFixture, tmp_path, sampler, database, routes=None, imported_at="2026-12-28T12:00:00Z"):
    data = load_route_data(osm.write(tmp_path / "route.osm"))
    config = run_config(routes or [configured_route()])
    provenance = Provenance(config.source, source_timestamp="2026-12-27T21:21:36Z", started_at=imported_at)
    families, _ = stitch_families(plan_run(config, data.relations, discover=False), data)
    output = measure_families(families, sampler, config.country, provenance)
    files = write_run_files(output, tmp_path / f"run-{imported_at}")
    database.executescript(files.import_sql.read_text())
    return output, files


def rows_by_slug(database) -> dict[str, dict]:
    return {row["slug"]: dict(row) for row in database.execute("SELECT * FROM routes")}


def test_a_run_loads_the_route_its_stages_and_variants_with_measurements(tmp_path, sampler, database):
    run_import(osm_for_test_way(), tmp_path, sampler, database)

    rows = rows_by_slug(database)
    assert sorted(rows) == ["test-way", "test-way-east", "test-way-high-route", "test-way-west"]
    route = rows["test-way"]
    assert route["id"] == "osm:relation:1"
    assert (route["kind"], route["parent_id"], route["position"]) == ("route", None, None)
    assert (route["name"], route["ref"], route["network"], route["operator"]) == (
        "Test Way",
        "TW",
        "nwn",
        "Test Trails",
    )
    assert route["distance_m"] == pytest.approx(700, abs=5)
    assert route["distance_official_m"] == 700
    assert (route["piece_count"], route["max_gap_m"], route["ferry_m"]) == (1, 0, 0)
    assert route["ascent_m"] == pytest.approx(100, abs=4)
    assert route["descent_m"] == 0
    assert (route["min_ele_m"], route["max_ele_m"]) == (100, 200)
    assert json.loads(route["sac_scale_share"]) == {"hiking": pytest.approx(50, abs=1), "mountain_hiking": 50.0}
    assert json.loads(route["surface_share"]) == {"gravel": pytest.approx(50, abs=1), "unknown": 50.0}
    assert json.loads(route["countries"]) == ["gb"]
    assert (route["min_lon"], route["max_lon"]) == (0.0, 0.01)
    assert route["geometry_key"] == "routes/osm-relation-1/geometry.geojson"
    assert route["profile_key"] == "routes/osm-relation-1/profile.json"
    assert route["imported_at"] == "2026-12-28T12:00:00Z"
    assert route["source_updated_at"] == "2026-01-01T00:00:00Z"

    stages = [
        (rows[slug]["kind"], rows[slug]["parent_id"], rows[slug]["position"])
        for slug in ("test-way-west", "test-way-east")
    ]
    assert stages == [("stage", "osm:relation:1", 0), ("stage", "osm:relation:1", 1)]
    variant = rows["test-way-high-route"]
    assert (variant["kind"], variant["parent_id"], variant["position"]) == ("variant", "osm:relation:1", 0)


def test_each_row_gets_a_simplified_line_and_an_elevation_profile(tmp_path, sampler, database):
    output, files = run_import(osm_for_test_way(), tmp_path, sampler, database)

    assert len(output.objects) == 2 * len(output.rows)
    geometry = json.loads((files.objects_root / "routes/osm-relation-1/geometry.geojson").read_text())
    assert geometry["id"] == "osm:relation:1"
    assert geometry["geometry"]["type"] == "MultiLineString"
    assert geometry["geometry"]["coordinates"] == [[[0.0, 51.0], [0.01, 51.0]]]  # a straight line simplifies away
    profile = json.loads((files.objects_root / "routes/osm-relation-1/profile.json").read_text())
    assert profile["route_id"] == "osm:relation:1"
    assert profile["distances_m"][:3] == [0, 25, 50]
    assert len(profile["elevations_m"]) == len(profile["distances_m"])
    assert profile["piece_starts"] == []


def test_running_the_same_import_again_changes_nothing(tmp_path, sampler, database):
    run_import(osm_for_test_way(), tmp_path, sampler, database)
    first = rows_by_slug(database)

    run_import(osm_for_test_way(), tmp_path, sampler, database)

    assert rows_by_slug(database) == first
    assert database.execute("SELECT count(*) FROM routes_staging").fetchone()[0] == 0


def test_rows_that_drop_out_of_the_run_are_deleted(tmp_path, sampler, database):
    run_import(osm_for_test_way(), tmp_path, sampler, database)
    osm = osm_for_test_way()
    osm.relations[ROUTE_ID] = ([("r", 2, ""), ("r", 3, "")], osm.relations[ROUTE_ID][1])  # the variant is unlisted

    run_import(osm, tmp_path, sampler, database, imported_at="2027-01-04T12:00:00Z")

    assert sorted(rows_by_slug(database)) == ["test-way", "test-way-east", "test-way-west"]


def test_a_relation_recreated_under_a_new_id_keeps_its_slug_and_the_old_id_redirects(tmp_path, sampler, database):
    run_import(osm_for_test_way(), tmp_path, sampler, database)
    osm = osm_for_test_way()
    osm.relations[7] = osm.relations.pop(ROUTE_ID)  # deleted and redrawn as relation 7

    run_import(osm, tmp_path, sampler, database, routes=[configured_route(relation_id=7)], imported_at="2027-01-04")

    rows = rows_by_slug(database)
    assert rows["test-way"]["id"] == "osm:relation:7"
    assert rows["test-way-west"]["parent_id"] == "osm:relation:7"
    aliases = [tuple(row) for row in database.execute("SELECT old_id, new_id FROM route_aliases")]
    assert aliases == [("osm:relation:1", "osm:relation:7")]


def test_route_names_and_refs_are_searchable(tmp_path, sampler, database):
    run_import(osm_for_test_way(), tmp_path, sampler, database)

    def search(query):
        return sorted(
            row["slug"]
            for row in database.execute(
                "SELECT routes.slug FROM routes_fts JOIN routes ON routes.rowid = routes_fts.rowid "
                "WHERE routes_fts MATCH ?",
                (query,),
            )
        )

    assert search("high") == ["test-way-high-route"]
    assert search("TW") == ["test-way"]
    assert len(search("test")) == 4


def test_each_successful_load_is_recorded_with_the_extract_it_came_from(tmp_path, sampler, database):
    run_import(osm_for_test_way(), tmp_path, sampler, database)
    run_import(osm_for_test_way(), tmp_path, sampler, database, imported_at="2027-01-04T12:00:00Z")

    runs = [dict(row) for row in database.execute("SELECT * FROM import_runs ORDER BY id")]
    assert [run["started_at"] for run in runs] == ["2026-12-28T12:00:00Z", "2027-01-04T12:00:00Z"]
    assert runs[-1]["dataset"] == "routes"
    assert runs[-1]["source"] == "test:extract"
    assert runs[-1]["source_timestamp"] == "2026-12-27T21:21:36Z"
    assert runs[-1]["row_count"] == 4
    assert runs[-1]["status"] == "succeeded"
    assert runs[-1]["finished_at"].endswith("Z")


def test_names_with_quotes_are_stored_as_written(tmp_path, sampler, database):
    osm = osm_for_test_way()
    members, tags = osm.relations[ROUTE_ID]
    osm.relations[ROUTE_ID] = (members, {**tags, "name": "Wainwright's Way; DROP TABLE routes; --"})

    run_import(osm, tmp_path, sampler, database)

    names = [row["name"] for row in database.execute("SELECT name FROM routes WHERE kind = 'route'")]
    assert names == ["Wainwright's Way; DROP TABLE routes; --"]


def rename_relation(osm: OsmFixture, relation_id: int, name: str) -> OsmFixture:
    members, tags = osm.relations[relation_id]
    osm.relations[relation_id] = (members, {**tags, "name": name})
    return osm


def current_slug_for(database, old_slug: str) -> str | None:
    """The redirect lookup the app does for /routes/<old-slug> (docs/schema.md)."""
    row = database.execute(
        "SELECT routes.slug FROM route_slug_aliases JOIN routes ON routes.id = route_slug_aliases.route_id "
        "WHERE route_slug_aliases.old_slug = ?",
        (old_slug,),
    ).fetchone()
    return row["slug"] if row else None


def test_a_renamed_stage_gets_a_new_slug_and_its_old_slug_redirects(tmp_path, sampler, database):
    run_import(osm_for_test_way(), tmp_path, sampler, database)

    renamed = rename_relation(osm_for_test_way(), 2, "Test Way (Western Section)")
    run_import(renamed, tmp_path, sampler, database, imported_at="2027-01-04T12:00:00Z")

    assert "test-way-western-section" in rows_by_slug(database)
    aliases = [tuple(row) for row in database.execute("SELECT old_slug, route_id, created_at FROM route_slug_aliases")]
    assert aliases == [("test-way-west", "osm:relation:2", "2027-01-04T12:00:00Z")]
    assert current_slug_for(database, "test-way-west") == "test-way-western-section"


def test_renaming_back_retires_the_alias_for_the_slug_in_use_again(tmp_path, sampler, database):
    run_import(osm_for_test_way(), tmp_path, sampler, database)
    run_import(rename_relation(osm_for_test_way(), 2, "Test Way (Western Section)"), tmp_path, sampler, database)

    run_import(osm_for_test_way(), tmp_path, sampler, database)

    assert current_slug_for(database, "test-way-west") is None
    assert current_slug_for(database, "test-way-western-section") == "test-way-west"


def test_an_old_slug_follows_its_route_when_osm_recreates_the_relation(tmp_path, sampler, database):
    run_import(osm_for_test_way(), tmp_path, sampler, database)
    run_import(rename_relation(osm_for_test_way(), 2, "Test Way (Western Section)"), tmp_path, sampler, database)
    recreated = rename_relation(osm_for_test_way(), 2, "Test Way (Western Section)")
    recreated.relations[8] = recreated.relations.pop(2)  # stage 2 deleted and redrawn as relation 8
    members, tags = recreated.relations[ROUTE_ID]
    recreated.relations[ROUTE_ID] = ([("r", 8, "") if member == ("r", 2, "") else member for member in members], tags)

    run_import(recreated, tmp_path, sampler, database)

    assert current_slug_for(database, "test-way-west") == "test-way-western-section"
    assert database.execute("SELECT route_id FROM route_slug_aliases").fetchone()["route_id"] == "osm:relation:8"


def test_two_stages_can_swap_names(tmp_path, sampler, database):
    run_import(osm_for_test_way(), tmp_path, sampler, database)
    swapped = rename_relation(rename_relation(osm_for_test_way(), 2, "Test Way (East)"), 3, "Test Way (West)")

    run_import(swapped, tmp_path, sampler, database)

    rows = rows_by_slug(database)
    assert (rows["test-way-east"]["id"], rows["test-way-west"]["id"]) == ("osm:relation:2", "osm:relation:3")
    assert database.execute("SELECT count(*) FROM route_slug_aliases").fetchone()[0] == 0


def test_an_unchanged_route_is_not_rewritten_and_keeps_the_time_it_last_changed(tmp_path, sampler, database):
    run_import(osm_for_test_way(), tmp_path, sampler, database, imported_at="2026-12-28T12:00:00Z")

    renamed = rename_relation(osm_for_test_way(), 3, "Test Way (Eastern Section)")
    run_import(renamed, tmp_path, sampler, database, imported_at="2027-01-04T12:00:00Z")

    imported = {slug: row["imported_at"] for slug, row in rows_by_slug(database).items()}
    assert imported["test-way"] == "2026-12-28T12:00:00Z"
    assert imported["test-way-eastern-section"] == "2027-01-04T12:00:00Z"


def test_search_follows_renames_without_a_rebuild(tmp_path, sampler, database):
    run_import(osm_for_test_way(), tmp_path, sampler, database)
    run_import(rename_relation(osm_for_test_way(), 3, "Test Way (Eastern Section)"), tmp_path, sampler, database)

    def search(query):
        sql = (
            "SELECT routes.slug FROM routes_fts JOIN routes ON routes.rowid = routes_fts.rowid WHERE routes_fts MATCH ?"
        )
        return [row["slug"] for row in database.execute(sql, (query,))]

    assert search("eastern") == ["test-way-eastern-section"]
    assert search("east") == []
    database.execute("INSERT INTO routes_fts (routes_fts) VALUES ('integrity-check')")
