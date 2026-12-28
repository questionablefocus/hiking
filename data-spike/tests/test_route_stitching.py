"""Behaviour of the route step: OSM relation in, continuous route line and findings out."""

import pytest

from hiking_spike.config import NamedPoint, PilotRoute
from hiking_spike.osm_model import load_route_data
from hiking_spike.routes import analyse_route

from .osm_fixtures import LAT, OsmFixture

ROUTE_ID = 1


def pilot_route(variant_relation_ids=()) -> PilotRoute:
    return PilotRoute(
        slug="test-way",
        name="Test Way",
        relation_id=ROUTE_ID,
        variant_relation_ids=list(variant_relation_ids),
        start=NamedPoint("West end", 0.0, LAT),
        end=NamedPoint("East end", 0.01, LAT),
    )


def analyse(fixture: OsmFixture, tmp_path, official_km=None, variant_relation_ids=()):
    data = load_route_data(fixture.write(tmp_path / "route.osm"))
    published = {"official_distance_km": official_km} if official_km else {}
    result, line = analyse_route(pilot_route(variant_relation_ids), data, published)
    return result, line


def test_members_listed_out_of_order_and_reversed_still_join_into_one_line_from_the_start(tmp_path):
    osm = OsmFixture()
    osm.path_along(10, 100, [0.000, 0.002, 0.004])
    osm.path_along(11, 200, [0.004, 0.006])
    osm.path_along(12, 300, [0.010, 0.008, 0.006])  # drawn east to west
    osm.relation(ROUTE_ID, [("w", 12, ""), ("w", 10, ""), ("w", 11, "")], type="route", route="hiking", name="Test Way")

    result, line = analyse(osm, tmp_path, official_km=0.7)

    assert result["chosen"]["pieces"] == 1
    assert result["chosen"]["missing_gaps"] == 0
    assert line.pieces[0].coords[0] == pytest.approx((0.0, LAT))
    assert line.pieces[0].coords[-1] == pytest.approx((0.01, LAT))
    assert result["chosen"]["walking_m"] == pytest.approx(700, abs=5)
    assert abs(result["chosen"]["difference_from_official_pct"]) < 1
    assert result["ends_off_official_m"] == {"start": 0, "end": 0}


def test_a_hole_in_the_route_is_reported_with_its_size(tmp_path):
    osm = OsmFixture()
    osm.path_along(10, 100, [0.000, 0.004])
    osm.path_along(11, 200, [0.0055, 0.010])  # about 105 m further on, not connected
    osm.relation(ROUTE_ID, [("w", 10, ""), ("w", 11, "")], type="route", route="hiking")

    result, _ = analyse(osm, tmp_path)

    assert result["chosen"]["pieces"] == 2
    assert result["chosen"]["missing_gap_sizes_m"] == [pytest.approx(105, abs=3)]


def test_ferry_crossings_are_not_walking_distance_and_are_reported_separately(tmp_path):
    osm = OsmFixture()
    osm.path_along(10, 100, [0.000, 0.004])
    osm.path_along(11, 200, [0.004, 0.006], route="ferry", name="Estuary ferry")
    osm.path_along(12, 300, [0.006, 0.010])
    osm.relation(ROUTE_ID, [("w", 10, ""), ("w", 11, ""), ("w", 12, "")], type="route", route="hiking")

    result, line = analyse(osm, tmp_path)

    assert result["chosen"]["ferry_crossings"] == 1
    assert result["chosen"]["ferry_km"] == pytest.approx(0.1, abs=0.05)
    assert result["chosen"]["walking_m"] == pytest.approx(560, abs=5)
    assert result["chosen"]["missing_gaps"] == 0
    assert len(line.pieces) == 2


def test_stage_sub_relations_are_joined_in_order_and_alternatives_stay_off_the_main_line(tmp_path):
    osm = OsmFixture()
    osm.path_along(10, 100, [0.000, 0.005])
    osm.path_along(11, 200, [0.005, 0.010])
    osm.path_along(20, 300, [0.002, 0.0035, 0.002])  # a short alternative loop
    osm.relation(2, [("w", 10, "")], type="route", route="hiking", name="Test Way (stage 1)")
    osm.relation(3, [("w", 11, "main")], type="route", route="hiking", name="Test Way (stage 2)")
    osm.relation(4, [("w", 20, "alternative")], type="route", route="hiking", name="Test Way (alternative)")
    osm.relation(
        ROUTE_ID,
        [("r", 3, ""), ("r", 2, ""), ("r", 4, "alternative")],
        type="superroute",
        route="hiking",
        network="nwn",
    )

    result, _ = analyse(osm, tmp_path)

    assert result["structure"]["kind"] == "parent with stage sub-relations"
    assert result["structure"]["stage_names"] == ["Test Way (stage 2)", "Test Way (stage 1)"]
    assert result["chosen"]["pieces"] == 1
    assert result["chosen"]["walking_m"] == pytest.approx(700, abs=5)
    assert [v["name"] for v in result["variants"]] == ["Test Way (alternative)"]


def test_spurs_listed_in_the_relation_do_not_break_the_main_line(tmp_path):
    osm = OsmFixture()
    osm.path_along(10, 100, [0.000, 0.005, 0.010])
    osm.node(400, 0.005, LAT + 0.001)
    osm.way(11, [400, osm.ways[10][0][1]])  # a 110 m spur to a car park, listed first
    osm.relation(ROUTE_ID, [("w", 11, ""), ("w", 10, "")], type="route", route="hiking")

    result, _ = analyse(osm, tmp_path)

    assert result["chosen"]["strategy"] == "graph"
    assert result["chosen"]["pieces"] == 1
    assert result["chosen"]["walking_m"] == pytest.approx(700, abs=5)


def test_a_ferry_beyond_the_end_of_the_route_is_not_counted(tmp_path):
    osm = OsmFixture()
    osm.path_along(10, 100, [0.000, 0.010])
    osm.path_along(11, 200, [0.010, 0.012], route="ferry")  # the relation runs on across a harbour
    osm.relation(ROUTE_ID, [("w", 10, ""), ("w", 11, "")], type="route", route="hiking")

    result, line = analyse(osm, tmp_path)

    assert result["chosen"]["ferry_crossings"] == 0
    assert result["chosen"]["walking_m"] == pytest.approx(700, abs=5)
    assert len(line.segments) == 1


def test_a_circular_route_keeps_the_whole_loop(tmp_path):
    osm = OsmFixture()
    osm.node(1, 0.000)
    osm.node(2, 0.010)
    osm.node(3, 0.005, LAT + 0.004)
    osm.way(10, [1, 2])
    osm.way(11, [2, 3])
    osm.way(12, [3, 1])
    osm.relation(ROUTE_ID, [("w", 10, ""), ("w", 11, ""), ("w", 12, "")], type="route", route="hiking", roundtrip="yes")

    result, line = analyse(osm, tmp_path)

    perimeter_m = result["stitching"]["member-order"]["walking_m"]
    assert result["chosen"]["strategy"] == "member-order"
    assert result["chosen"]["walking_m"] == perimeter_m
    assert result["stitching"]["graph"]["walking_m"] < perimeter_m * 0.6  # the graph keeps one side only
    assert line.pieces[0].coords[0] == line.pieces[0].coords[-1]
