"""Configured routes whose OSM relation doesn't match the official walk: cut at the official ends, loops started
at the official start, a route continued along another, and variants left out or named from their ends."""

import json
from dataclasses import replace

import pytest

from hiking_routes.config import Exclusion, NamedPoint
from hiking_routes.overview import build_overview

from .dem_fixtures import write_dem
from .osm_fixtures import LAT, OsmFixture, configured_route
from .run_fixtures import build_test_run, osm_for_test_way

METRES_PER_0_001_DEGREES = 70  # along the fixtures' line of latitude


@pytest.fixture
def sampler(tmp_path):
    return write_dem(tmp_path / "dem.tif", lambda lons: 100 + 0 * lons)


def rows_by_slug(osm, tmp_path, sampler, routes) -> dict:
    output, _ = build_test_run(osm, tmp_path, sampler, routes=routes)
    return {row.slug: row for row in output.rows}


def test_a_route_can_be_cut_at_its_official_ends(tmp_path, sampler):
    route = replace(
        configured_route(),
        start=NamedPoint("Official start", 0.002, LAT),
        end=NamedPoint("Official end", 0.008, LAT),
        cut_at_ends=True,
    )
    osm = osm_for_test_way()
    osm.path_along(10, 500, [0.000, 0.001, 0.002, 0.003, 0.004, 0.005])  # vertices to cut at
    osm.path_along(11, 600, [0.005, 0.006, 0.007, 0.008, 0.009, 0.010])

    rows = rows_by_slug(osm, tmp_path, sampler, [route])

    assert rows["test-way"].distance_m == pytest.approx(6 * METRES_PER_0_001_DEGREES, rel=0.02)
    assert rows["test-way"].min_lon == pytest.approx(0.002)
    assert rows["test-way"].max_lon == pytest.approx(0.008)


def test_without_the_flag_the_whole_relation_is_kept(tmp_path, sampler):
    route = replace(configured_route(), start=NamedPoint("Official start", 0.002, LAT))

    rows = rows_by_slug(osm_for_test_way(), tmp_path, sampler, [route])

    assert rows["test-way"].distance_m == pytest.approx(10 * METRES_PER_0_001_DEGREES, rel=0.02)


def a_square_loop() -> OsmFixture:
    """A loop round a square: south side drawn west to east from (0, LAT), then up, back and down."""
    osm = OsmFixture()
    corners = [(0.0, LAT), (0.004, LAT), (0.004, LAT + 0.004), (0.0, LAT + 0.004)]
    for node_id, (lon, lat) in enumerate(corners, start=1):
        osm.node(node_id, lon, lat)
    osm.way(10, [1, 2, 3, 4, 1])
    osm.relation(1, [("w", 10, "")], type="route", route="hiking", network="rwn", name="Test Loop", roundtrip="yes")
    return osm


def test_a_loop_starts_at_its_official_start(tmp_path, sampler):
    start = NamedPoint("Official start", 0.004, LAT + 0.004)  # the north-east corner
    route = replace(configured_route(slug="test-loop"), start=start, end=start)

    output, files = build_test_run(a_square_loop(), tmp_path, sampler, routes=[route])

    geometry = (files.objects_root / output.rows[0].geometry_key).read_text()
    assert '"coordinates":[[[0.004,51.004]' in geometry.replace(" ", "")
    assert output.rows[0].distance_m == pytest.approx(2 * 280 + 2 * 445, rel=0.01)  # the whole loop, once


def test_a_route_can_continue_along_another_to_its_end(tmp_path, sampler):
    osm = osm_for_test_way()
    osm.path_along(30, 300, [0.000, 0.003, 0.005])  # a feeder route joining Test Way halfway along
    osm.relation(20, [("w", 30, "")], type="route", route="hiking", network="nwn", name="Feeder Way")
    feeder = replace(
        configured_route(relation_id=20, slug="feeder-way"),
        end=NamedPoint("Test Way's end", 0.01, LAT),
        continues_along="test-way",
    )

    rows = rows_by_slug(osm, tmp_path, sampler, [configured_route(), feeder])

    assert rows["feeder-way"].distance_m == pytest.approx(rows["test-way"].distance_m, rel=0.02)
    assert rows["feeder-way"].piece_count == 1
    assert rows["feeder-way"].max_lon == pytest.approx(0.01)


def test_an_excluded_variant_is_left_out_of_its_family(tmp_path, sampler):
    output, _ = build_test_run(osm_for_test_way(), tmp_path, sampler, exclusions=[Exclusion(4, "every alternative")])

    assert sorted(row.slug for row in output.rows) == ["test-way", "test-way-east", "test-way-west"]


def test_an_unnamed_variant_is_named_from_where_it_runs(tmp_path, sampler):
    osm = osm_for_test_way()
    members, tags = osm.relations[4]
    osm.relations[4] = (
        members,
        {key: value for key, value in tags.items() if key != "name"} | {"from": "Ontón", "to": "Miono"},
    )

    rows = rows_by_slug(osm, tmp_path, sampler, [configured_route()])

    assert rows["test-way-onton-miono"].name == "Test Way: Ontón \u2013 Miono"


def test_a_route_shows_its_configured_display_name_and_keeps_its_osm_name_as_its_local_name(tmp_path, sampler):
    osm = osm_for_test_way()
    osm.relations[1][1]["name"] = "Camiño de Proba"
    route = replace(configured_route(), display_name="Camino de Prueba")

    rows = rows_by_slug(osm, tmp_path, sampler, [route])

    assert (rows["test-way"].name, rows["test-way"].local_name) == ("Camino de Prueba", "Camiño de Proba")
    assert (rows["test-way-west"].name, rows["test-way-west"].local_name) == ("Test Way (West)", None)


def test_without_a_display_name_a_route_shows_its_english_name(tmp_path, sampler):
    osm = osm_for_test_way()
    osm.relations[1][1].update({"name": "Llwybr Prawf", "name:en": "Test Way"})

    rows = rows_by_slug(osm, tmp_path, sampler, [configured_route()])

    assert (rows["test-way"].name, rows["test-way"].local_name) == ("Test Way", "Llwybr Prawf")


def test_a_lone_stage_that_is_the_whole_route_is_not_a_stage(tmp_path, sampler):
    osm = osm_for_test_way()
    osm.relation(5, [("w", 10, ""), ("w", 11, "")], type="route", name="Test Way (Main)")
    osm.relations[1] = ([("r", 5, ""), ("r", 4, "alternative")], osm.relations[1][1])

    rows = rows_by_slug(osm, tmp_path, sampler, [configured_route()])

    assert sorted(rows) == ["test-way", "test-way-high-route"]


def test_stages_are_cut_at_the_routes_official_ends_too(tmp_path, sampler):
    route = replace(configured_route(), start=NamedPoint("Official start", 0.002, LAT), cut_at_ends=True)
    osm = osm_for_test_way()
    osm.path_along(10, 500, [0.000, 0.001, 0.002, 0.003, 0.004, 0.005])

    rows = rows_by_slug(osm, tmp_path, sampler, [route])

    assert rows["test-way-west"].min_lon == pytest.approx(0.002)
    assert rows["test-way-west"].distance_m == pytest.approx(3 * METRES_PER_0_001_DEGREES, rel=0.02)
    assert rows["test-way-east"].max_lon == pytest.approx(0.010)  # nowhere near an official end: whole


def test_a_stage_named_only_after_its_route_shows_its_configured_name_without_a_local_name(tmp_path, sampler):
    osm = osm_for_test_way()
    osm.relations[2][1]["name"] = "Test Way"
    route = replace(configured_route(), part_names={2: "Test Way - Westshire"})

    rows = rows_by_slug(osm, tmp_path, sampler, [route])

    westshire = next(row for row in rows.values() if row.name == "Test Way - Westshire")
    assert (westshire.kind, westshire.local_name) == ("stage", None)


def test_a_variant_shows_the_name_its_route_configures_for_it_and_keeps_osms_as_its_local_name(tmp_path, sampler):
    osm = osm_for_test_way()
    osm.relations[4][1]["name"] = "TW hr-HR High Route"
    route = replace(configured_route(), part_names={4: "High Route"})

    rows = rows_by_slug(osm, tmp_path, sampler, [route])

    high_route = next(row for row in rows.values() if row.kind == "variant")
    assert (high_route.name, high_route.local_name) == ("High Route", "TW hr-HR High Route")


def overview_of(output) -> tuple[list[dict], list[dict]]:
    overview = build_overview(output.rows, {obj.key: obj.body for obj in output.objects})
    return json.loads(overview.routes.body), json.loads(overview.walking_times.body)


def test_a_route_slower_than_tobler_for_thru_hikers_gives_its_time_factor_to_every_part_in_the_overview(
    tmp_path, sampler
):
    route = replace(configured_route(), thru_hike_time_factor=1.25)
    output, _ = build_test_run(osm_for_test_way(), tmp_path, sampler, routes=[route])

    summaries, walking_times = overview_of(output)

    assert [summary["thruHikeTimeFactor"] for summary in summaries] == [1.25]
    assert len(walking_times) == 4  # the route, its two stages and its variant
    assert {entry["thruHikeTimeFactor"] for entry in walking_times} == {1.25}


def test_other_routes_overview_entries_have_no_time_factor(tmp_path, sampler):
    output, _ = build_test_run(osm_for_test_way(), tmp_path, sampler, routes=[configured_route()])

    summaries, walking_times = overview_of(output)

    assert not any("thruHikeTimeFactor" in entry for entry in [*summaries, *walking_times])


def test_a_configured_official_distance_is_shown_for_the_route_and_wins_over_its_distance_tag(tmp_path, sampler):
    osm = osm_for_test_way()
    osm.relations[1][1]["distance"] = "1"
    route = replace(configured_route(), official_distance_m=4_264_762)

    rows = rows_by_slug(osm, tmp_path, sampler, [route])

    assert rows["test-way"].distance_official_m == 4_264_762
    assert all(row.distance_official_m is None for row in rows.values() if row.kind != "route")


def test_cut_at_ends_raises_a_clear_error_when_start_and_end_collapse_to_no_pieces(tmp_path, sampler):
    # Both official start and official end snap to the very last vertex of the route, leaving 0 pieces.
    route = replace(
        configured_route(),
        start=NamedPoint("Past east end", 0.05, LAT),
        end=NamedPoint("Also past east end", 0.06, LAT),
        cut_at_ends=True,
    )

    with pytest.raises(ValueError, match="test-way"):
        rows_by_slug(osm_for_test_way(), tmp_path, sampler, [route])


def test_continued_along_keeps_the_join_vertex_when_routes_meet_more_than_a_metre_apart(tmp_path, sampler):
    osm = osm_for_test_way()
    # Feeder ends ~20 m south of Test Way's join point (0.005, LAT), within the 50 m continuation join tolerance.
    osm.node(300, 0.000, LAT - 0.00018)
    osm.node(301, 0.005, LAT - 0.00018)
    osm.way(30, [300, 301])
    osm.relation(20, [("w", 30, "")], type="route", route="hiking", network="nwn", name="Offset Feeder")
    feeder = replace(
        configured_route(relation_id=20, slug="offset-feeder"),
        end=NamedPoint("Test Way's end", 0.01, LAT),
        continues_along="test-way",
    )

    output, files = build_test_run(osm, tmp_path, sampler, routes=[configured_route(), feeder])

    feeder_row = next(row for row in output.rows if row.slug == "offset-feeder")
    geometry = json.loads((files.objects_root / feeder_row.geometry_key).read_text())
    coords = geometry["geometry"]["coordinates"][0]
    # Both the feeder's end and Test Way's join vertex (0.005, 51.0) are preserved (not skipped across 20 m).
    assert any(lon == pytest.approx(0.005) and lat == pytest.approx(LAT) for lon, lat in coords)
    assert feeder_row.piece_count == 1
