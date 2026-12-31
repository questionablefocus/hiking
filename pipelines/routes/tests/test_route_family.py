"""A route's stages and variants: which relations they are, which way they run, their order and their slugs."""

import math
from dataclasses import replace

import pytest

from hiking_routes.d1_import import Provenance
from hiking_routes.discovery import plan_run
from hiking_routes.importer import measure_families, stitch_families
from hiking_routes.osm_model import load_route_data

from .dem_fixtures import write_dem
from .osm_fixtures import LAT, ROUTE_ID, OsmFixture, configured_route, run_config, stitch_configured_family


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

    family = stitch_configured_family(osm, tmp_path, configured_route())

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

    family = stitch_configured_family(osm, tmp_path, configured_route(variant_relation_ids=[5]))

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

    family = stitch_configured_family(osm, tmp_path, configured_route(variant_relation_ids=[99]))

    assert family.variants == []


def test_stages_and_variants_get_slugs_from_their_names_and_clashes_get_the_relation_id(tmp_path):
    osm = OsmFixture()
    for index, (rid, name) in enumerate(
        [
            (2, "Pennine Way (Edale to Crowden)"),
            (3, "Pennine Way"),
            (4, "Bowes Loop"),
            (5, "High Route"),
            (6, "High Route"),
        ]
    ):
        lon = 0.001 * index
        osm.path_along(10 + index, 100 * (index + 1), [lon, lon + 0.001])
        osm.relation(rid, [("w", 10 + index, "")], type="route", route="hiking", name=name)
    osm.relation(
        1,
        [("r", 2, ""), ("r", 3, ""), ("r", 4, "alternative"), ("r", 5, "alternative"), ("r", 6, "alternative")],
        type="superroute",
        route="hiking",
        network="nwn",
        name="Pennine Way",
    )

    data = load_route_data(osm.write(tmp_path / "pennine.osm"))
    config = run_config([configured_route(relation_id=1, slug="pennine-way")])
    families, _ = stitch_families(plan_run(config, data.relations, discover=False), data)
    with write_dem(tmp_path / "dem.tif", lambda lons: 100 + 0 * lons) as sampler:
        output = measure_families(
            families, sampler, dict.fromkeys(data.ways, ("gb",)), Provenance("test", None, "2026-12-30T12:00:00Z")
        )

    assert {row.id: row.slug for row in output.rows} == {
        "osm:relation:1": "pennine-way",
        "osm:relation:2": "pennine-way-edale-to-crowden",
        "osm:relation:3": "pennine-way-3",
        "osm:relation:4": "pennine-way-bowes-loop",
        "osm:relation:5": "pennine-way-high-route-5",
        "osm:relation:6": "pennine-way-high-route-6",
    }


def test_two_configured_routes_cannot_share_a_slug(tmp_path):
    osm = OsmFixture()
    osm.path_along(10, 100, [0.000, 0.005])
    osm.path_along(11, 200, [0.005, 0.010])
    osm.relation(1, [("w", 10, "")], type="route", route="hiking", name="A")
    osm.relation(2, [("w", 11, "")], type="route", route="hiking", name="B")

    data = load_route_data(osm.write(tmp_path / "clash.osm"))
    config = run_config(
        [configured_route(relation_id=1, slug="test-way"), configured_route(relation_id=2, slug="test-way")]
    )
    families, _ = stitch_families(plan_run(config, data.relations, discover=False), data)
    with (
        write_dem(tmp_path / "dem.tif", lambda lons: 100 + 0 * lons) as sampler,
        pytest.raises(ValueError, match="test-way"),
    ):
        measure_families(
            families, sampler, dict.fromkeys(data.ways, ("gb",)), Provenance("test", None, "2026-12-30T12:00:00Z")
        )


def test_a_loops_stages_are_numbered_from_its_first_listed_stage_wherever_its_line_starts(tmp_path):
    osm = OsmFixture()
    for index in range(12):
        angle = 2 * math.pi * index / 12
        osm.node(100 + index, 0.0075 + 0.006 * math.cos(angle), LAT + 0.0015 * math.sin(angle))
    for index in range(0, 12, 2):
        osm.way(10 + index // 2, [100 + index, 101 + index, 100 + (index + 2) % 12])
    osm.relation(31, [("w", 10, ""), ("w", 11, "")], type="route", name="Test Ring (Section 01)")
    osm.relation(32, [("w", 12, ""), ("w", 13, "")], type="route", name="Test Ring (Section 02)")
    osm.relation(33, [("w", 14, ""), ("w", 15, "")], type="route", name="Test Ring (Section 03)")
    ways_from_section_03 = [("w", way, "") for way in (14, 15, 10, 11, 12, 13)]  # so the line starts in section 03
    stages = [("r", 31, ""), ("r", 32, ""), ("r", 33, "")]
    osm.relation(
        ROUTE_ID,
        ways_from_section_03 + stages,
        type="route",
        route="hiking",
        network="rwn",
        roundtrip="yes",
        name="Ring",
    )
    data = load_route_data(osm.write(tmp_path / "ring.osm"))

    [family], _ = stitch_families(plan_run(run_config(), data.relations), data)

    assert family.route.line.pieces[0].coords[0] == pytest.approx(data.ways[14].coords[0])
    assert [(stage.relation.id, stage.position) for stage in family.stages] == [(31, 0), (32, 1), (33, 2)]


def stages_listed_out_of_place() -> OsmFixture:
    """Test Way's stages listed 1, 2, 3, where stage 3 lies next to the end of stage 1 and stage 2 far beyond it,
    with gaps between them: joining the nearest pieces walks 1, 3, 2."""
    osm = OsmFixture()
    osm.path_along(10, 100, [0.000, 0.002])
    osm.path_along(11, 200, [0.010, 0.012])
    osm.path_along(12, 300, [0.003, 0.005])
    for relation_id, way_id, number in ((11, 10, 1), (12, 11, 2), (13, 12, 3)):
        osm.relation(relation_id, [("w", way_id, "")], type="route", route="foot", name=f"Test Way Stage {number}")
    osm.relation(ROUTE_ID, [("r", 11, ""), ("r", 12, ""), ("r", 13, "")], type="superroute", name="Test Way")
    return osm


def stage_names_in_order(family) -> list[str]:
    return [stage.relation.tags["name"] for stage in sorted(family.stages, key=lambda stage: stage.position)]


def test_a_route_walked_stage_by_stage_follows_its_stages_in_the_order_its_relation_lists_them(tmp_path):
    osm = stages_listed_out_of_place()
    by_nearest_piece = stitch_configured_family(osm, tmp_path, configured_route())
    stage_by_stage = stitch_configured_family(osm, tmp_path, replace(configured_route(), stages_in_member_order=True))

    assert stage_names_in_order(by_nearest_piece) == ["Test Way Stage 1", "Test Way Stage 3", "Test Way Stage 2"]
    assert stage_names_in_order(stage_by_stage) == ["Test Way Stage 1", "Test Way Stage 2", "Test Way Stage 3"]
    route_line = stage_by_stage.route.line
    assert [piece.coords[0][0] for piece in route_line.pieces] == pytest.approx([0.000, 0.010, 0.005])
    assert len(route_line.missing_gaps) == 2
