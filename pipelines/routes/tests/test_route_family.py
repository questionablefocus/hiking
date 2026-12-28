"""A route's stages and variants: which relations they are, which way they run, and in what order."""

import pytest

from hiking_routes.osm_model import load_route_data
from hiking_routes.route_family import stitch_route_family

from .osm_fixtures import LAT, ROUTE_ID, OsmFixture, configured_route


def test_stages_are_numbered_in_walking_order_whatever_order_the_route_lists_them(tmp_path):
    osm = OsmFixture()
    osm.path_along(10, 100, [0.000, 0.003])
    osm.path_along(11, 200, [0.003, 0.006])
    osm.path_along(12, 300, [0.010, 0.006])  # drawn against the walking direction
    osm.relation(21, [("w", 10, "")], type="route", name="Test Way (part 1a)")
    osm.relation(22, [("w", 11, "")], type="route", name="Test Way (part 1b)")
    osm.relation(2, [("r", 21, ""), ("r", 22, "")], type="route", name="Test Way (stage 1)")
    osm.relation(3, [("w", 12, "main")], type="route", name="Test Way (stage 2)")
    osm.relation(ROUTE_ID, [("r", 3, ""), ("r", 2, "")], type="superroute", route="hiking", name="Test Way")

    family = stitch_route_family(configured_route(), load_route_data(osm.write(tmp_path / "route.osm")))

    assert family.route.line.length_m == pytest.approx(700, abs=5)
    assert [(stage.relation.id, stage.position) for stage in family.stages] == [(2, 0), (3, 1)]
    assert family.stages[0].line.length_m == pytest.approx(420, abs=5)  # its nested parts stay inside it
    stage_2_line = family.stages[1].line.pieces[0].coords
    assert (stage_2_line[0], stage_2_line[-1]) == (pytest.approx((0.006, LAT)), pytest.approx((0.01, LAT)))


def test_variants_listed_by_the_route_or_named_in_the_config_run_in_the_routes_direction(tmp_path):
    osm = OsmFixture()
    osm.path_along(10, 100, [0.000, 0.002, 0.006, 0.008, 0.010])
    osm.node(400, 0.007, LAT + 0.001)
    osm.way(20, [osm.ways[10][0][2], 400, osm.ways[10][0][3]])  # a bump north between 0.006 and 0.008
    osm.node(500, 0.001, LAT - 0.001)
    osm.way(30, [osm.ways[10][0][1], 500])  # 0.002 back to 0.001: drawn against the walking direction
    osm.way(31, [500, osm.ways[10][0][0]])
    osm.relation(4, [("w", 20, "")], type="route", name="Test Way (high route)")
    osm.relation(5, [("w", 30, "alternative"), ("w", 31, "")], type="route", name="Test Way (low route)")
    osm.relation(ROUTE_ID, [("w", 10, ""), ("r", 4, "alternative")], type="route", route="hiking", name="Test Way")

    family = stitch_route_family(
        configured_route(variant_relation_ids=[5]), load_route_data(osm.write(tmp_path / "route.osm"))
    )

    assert family.route.line.length_m == pytest.approx(700, abs=5)
    assert [(variant.relation.id, variant.position) for variant in family.variants] == [(5, 0), (4, 1)]
    low_route = family.variants[0].line.pieces
    assert len(low_route) == 1  # every way of a variant relation counts, whatever its role
    assert low_route[0].coords[0] == pytest.approx((0.0, LAT))
    assert low_route[0].coords[-1] == pytest.approx((0.002, LAT))


def test_a_variant_missing_from_the_extract_is_skipped(tmp_path):
    osm = OsmFixture()
    osm.path_along(10, 100, [0.000, 0.010])
    osm.relation(ROUTE_ID, [("w", 10, "")], type="route", route="hiking", name="Test Way")

    family = stitch_route_family(
        configured_route(variant_relation_ids=[99]), load_route_data(osm.write(tmp_path / "route.osm"))
    )

    assert family.variants == []
