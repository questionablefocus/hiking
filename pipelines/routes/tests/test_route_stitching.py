"""Joining an OSM route relation into a continuous line, in walking order from the official start."""

import pytest

from hiking_routes.osm_model import load_route_data
from hiking_routes.route_family import stitch_route_family

from .osm_fixtures import LAT, ROUTE_ID, WEST_END, OsmFixture, configured_route


def stitch(fixture: OsmFixture, tmp_path):
    data = load_route_data(fixture.write(tmp_path / "route.osm"))
    return stitch_route_family(configured_route(), data).route.line


def test_members_listed_out_of_order_and_reversed_still_join_into_one_line_from_the_start(tmp_path):
    osm = OsmFixture()
    osm.path_along(10, 100, [0.000, 0.002, 0.004])
    osm.path_along(11, 200, [0.004, 0.006])
    osm.path_along(12, 300, [0.010, 0.008, 0.006])  # drawn east to west
    osm.relation(ROUTE_ID, [("w", 12, ""), ("w", 10, ""), ("w", 11, "")], type="route", route="hiking")

    line = stitch(osm, tmp_path)

    assert len(line.pieces) == 1
    assert line.missing_gaps == []
    assert line.pieces[0].coords[0] == pytest.approx(WEST_END)
    assert line.pieces[0].coords[-1] == pytest.approx((0.01, LAT))
    assert line.length_m == pytest.approx(700, abs=5)


def test_a_hole_in_the_route_is_reported_with_its_size(tmp_path):
    osm = OsmFixture()
    osm.path_along(10, 100, [0.000, 0.004])
    osm.path_along(11, 200, [0.0055, 0.010])  # about 105 m further on, not connected
    osm.relation(ROUTE_ID, [("w", 10, ""), ("w", 11, "")], type="route", route="hiking")

    line = stitch(osm, tmp_path)

    assert len(line.pieces) == 2
    assert [gap.distance_m for gap in line.missing_gaps] == [pytest.approx(105, abs=3)]


def test_ferry_crossings_are_not_walking_distance_and_are_reported_separately(tmp_path):
    osm = OsmFixture()
    osm.path_along(10, 100, [0.000, 0.004])
    osm.path_along(11, 200, [0.004, 0.006], route="ferry", name="Estuary ferry")
    osm.path_along(12, 300, [0.006, 0.010])
    osm.relation(ROUTE_ID, [("w", 10, ""), ("w", 11, ""), ("w", 12, "")], type="route", route="hiking")

    line = stitch(osm, tmp_path)

    assert [gap.distance_m for gap in line.ferry_gaps] == [pytest.approx(140, abs=5)]
    assert line.length_m == pytest.approx(560, abs=5)
    assert line.missing_gaps == []
    assert len(line.pieces) == 2


def test_spurs_listed_in_the_relation_do_not_break_the_main_line(tmp_path):
    osm = OsmFixture()
    osm.path_along(10, 100, [0.000, 0.005, 0.010])
    osm.node(400, 0.005, LAT + 0.001)
    osm.way(11, [400, osm.ways[10][0][1]])  # a 110 m spur to a car park, listed first
    osm.relation(ROUTE_ID, [("w", 11, ""), ("w", 10, "")], type="route", route="hiking")

    line = stitch(osm, tmp_path)

    assert line.strategy == "graph"
    assert len(line.pieces) == 1
    assert line.length_m == pytest.approx(700, abs=5)


def test_a_ferry_beyond_the_end_of_the_route_is_not_counted(tmp_path):
    osm = OsmFixture()
    osm.path_along(10, 100, [0.000, 0.010])
    osm.path_along(11, 200, [0.010, 0.012], route="ferry")  # the relation runs on across a harbour
    osm.relation(ROUTE_ID, [("w", 10, ""), ("w", 11, "")], type="route", route="hiking")

    line = stitch(osm, tmp_path)

    assert line.ferry_gaps == []
    assert line.length_m == pytest.approx(700, abs=5)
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

    line = stitch(osm, tmp_path)

    assert line.strategy == "member-order"
    assert line.length_m > 1500  # all three sides, not just the longest path
    assert line.pieces[0].coords[0] == line.pieces[0].coords[-1]
