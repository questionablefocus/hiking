"""Importing every national and regional route: which relations become routes, stages and variants, and which
are excluded."""

import shutil

import pytest

from hiking_routes.config import Exclusion
from hiking_routes.d1_import import Provenance
from hiking_routes.discovery import plan_run
from hiking_routes.extract import extract_route_relations
from hiking_routes.importer import measure_families, stitch_families
from hiking_routes.osm_model import load_route_data

from .dem_fixtures import write_dem
from .osm_fixtures import LAT, OsmFixture, configured_route, run_config


def plan(osm: OsmFixture, tmp_path, config=None):
    data = load_route_data(osm.write(tmp_path / "routes.osm"))
    return plan_run(config or run_config(), data.relations), data


def route(osm: OsmFixture, relation_id: int, way_id: int, lons: list[float], **tags) -> int:
    osm.path_along(way_id, way_id * 100, lons)
    return osm.relation(relation_id, [("w", way_id, "")], type="route", route="hiking", **tags)


def test_every_national_regional_and_international_route_is_imported_but_not_local_or_non_hiking_ones(tmp_path):
    osm = OsmFixture()
    route(osm, 1, 10, [0.000, 0.001], network="nwn", name="National Way")
    route(osm, 2, 11, [0.002, 0.003], network="rwn", name="Regional Way")
    route(osm, 3, 12, [0.004, 0.005], network="iwn", name="E-Path")
    route(osm, 4, 13, [0.006, 0.007], network="lwn", name="Village Walk")
    osm.path_along(14, 1400, [0.008, 0.009])
    osm.relation(5, [("w", 14, "")], type="route", route="bicycle", network="nwn", name="Cycleway")

    run_plan, _ = plan(osm, tmp_path)

    assert [route_plan.relation_id for route_plan in run_plan.routes] == [1, 2, 3]


def test_a_national_route_inside_an_international_one_stays_a_route_of_its_own(tmp_path):
    osm = OsmFixture()
    route(osm, 1, 10, [0.000, 0.005], network="nwn", name="National Way")
    route(osm, 2, 11, [0.005, 0.010], name="E-Path link")  # an untagged section: part of the E-path
    osm.relation(3, [("r", 1, ""), ("r", 2, "")], type="superroute", route="hiking", network="iwn", name="E-Path")

    run_plan, _ = plan(osm, tmp_path)

    by_id = {route_plan.relation_id: route_plan for route_plan in run_plan.routes}
    assert sorted(by_id) == [1, 3]
    assert by_id[3].stage_ids == [2]


def test_a_stage_listed_by_two_routes_is_one_row_and_its_nested_parts_are_none(tmp_path):
    osm = OsmFixture()
    route(osm, 21, 10, [0.000, 0.002], network="rwn", name="Ridge Path (part 1a)")
    route(osm, 22, 11, [0.002, 0.005], network="rwn", name="Ridge Path (part 1b)")
    osm.relation(2, [("r", 21, ""), ("r", 22, "")], type="route", route="hiking", network="rwn", name="Ridge (1)")
    route(osm, 3, 12, [0.005, 0.010], network="rwn", name="Ridge Path (2)")
    route(osm, 4, 13, [0.004, 0.006], network="rwn", name="Ridge Path (high level)")
    osm.relation(
        5,
        [("r", 2, ""), ("r", 3, ""), ("r", 4, "alternative")],
        type="superroute",
        route="hiking",
        network="rwn",
        name="Ridge Path",
    )
    osm.relation(6, [("r", 3, "")], type="superroute", route="hiking", network="rwn", name="Ridge Path, eastern half")

    run_plan, _ = plan(osm, tmp_path)

    by_id = {route_plan.relation_id: route_plan for route_plan in run_plan.routes}
    assert sorted(by_id) == [5, 6]
    assert (by_id[5].stage_ids, by_id[5].variant_ids) == ([2, 3], [4])
    assert by_id[6].stage_ids == []  # route 5 claimed relation 3 first


def test_configured_routes_and_their_variants_are_claimed_before_anything_else(tmp_path):
    osm = OsmFixture()
    route(osm, 1, 10, [0.000, 0.010], network="nwn", name="Test Way")
    route(osm, 7, 11, [0.002, 0.004], network="nwn", name="Test Way detour")  # unlinked: only the config knows
    osm.relation(2, [("r", 1, "")], type="superroute", route="hiking", network="nwn", name="Test Way and more")

    run_plan, _ = plan(osm, tmp_path, run_config([configured_route(variant_relation_ids=[7])]))

    by_id = {route_plan.relation_id: route_plan for route_plan in run_plan.routes}
    assert sorted(by_id) == [1, 2]
    assert by_id[1].configured is not None
    assert by_id[1].variant_ids == [7]
    assert by_id[2].stage_ids == []


def test_routes_without_a_name_use_their_ref_and_unidentifiable_or_excluded_ones_are_left_out(tmp_path):
    osm = OsmFixture()
    route(osm, 1, 10, [0.000, 0.001], network="rwn", ref="RW1")
    route(osm, 2, 11, [0.002, 0.003], network="rwn")
    route(osm, 3, 12, [0.004, 0.005], network="rwn", name="Duplicate of something")

    run_plan, _ = plan(osm, tmp_path, run_config(exclusions=[Exclusion(3, "duplicate")]))

    assert [route_plan.relation_id for route_plan in run_plan.routes] == [1]
    assert run_plan.excluded == [Exclusion(2, "no name or ref"), Exclusion(3, "duplicate", "Duplicate of something")]


def test_a_route_without_a_configured_start_is_walked_from_the_outer_end_of_its_first_way(tmp_path):
    osm = OsmFixture()
    osm.path_along(10, 100, [0.010, 0.006])  # listed first, drawn towards the middle
    osm.path_along(11, 200, [0.006, 0.000])
    osm.relation(1, [("w", 10, ""), ("w", 11, "")], type="route", route="hiking", network="rwn", name="East-West")

    run_plan, data = plan(osm, tmp_path)
    families, failed = stitch_families(run_plan, data)

    line = families[0].route.line.pieces[0].coords
    assert (line[0], line[-1]) == (pytest.approx((0.010, LAT)), pytest.approx((0.0, LAT)))
    assert failed == []


def test_a_route_whose_ways_are_all_outside_the_extract_is_excluded(tmp_path):
    osm = OsmFixture()
    route(osm, 1, 10, [0.000, 0.010], network="nwn", name="Test Way")
    osm.relation(2, [("w", 999, "")], type="route", route="hiking", network="iwn", name="Elsewhere Path")

    run_plan, data = plan(osm, tmp_path)
    families, failed = stitch_families(run_plan, data)

    assert [family.route.relation.id for family in families] == [1]
    assert [(exclusion.relation_id, exclusion.reason.split(":")[0]) for exclusion in failed] == [(2, "failed to join")]


def test_discovered_routes_never_take_a_pilot_slug(tmp_path):
    osm = OsmFixture()
    osm.path_along(10, 100, [0.000, 0.005])
    osm.path_along(11, 200, [0.005, 0.010])
    osm.relation(2, [("w", 10, "")], type="route", route="hiking", name="Test Way (High Route)")
    osm.relation(
        1,
        [("w", 11, ""), ("r", 2, "alternative")],
        type="route",
        route="hiking",
        network="nwn",
        name="Test Way",
    )
    route(osm, 3, 12, [0.001, 0.002], network="rwn", name="Test Way High Route")
    route(osm, 4, 13, [0.003, 0.004], network="rwn", name="Downs Link")
    route(osm, 5, 14, [0.006, 0.007], network="rwn", name="Downs Link")

    config = run_config([configured_route(relation_id=1, slug="test-way")])
    run_plan, data = plan(osm, tmp_path, config)
    families, _ = stitch_families(run_plan, data)
    with write_dem(tmp_path / "dem.tif", lambda lons: 100 + 0 * lons) as sampler:
        output = measure_families(
            families, sampler, dict.fromkeys(data.ways, ("gb",)), Provenance("test", None, "2026-12-30T12:00:00Z")
        )

    slugs_by_id = {row.id: row.slug for row in output.rows}
    assert slugs_by_id == {
        "osm:relation:1": "test-way",
        "osm:relation:2": "test-way-high-route",
        "osm:relation:3": "test-way-high-route-3",
        "osm:relation:4": "downs-link-4",
        "osm:relation:5": "downs-link-5",
    }


def test_variants_inside_untagged_sections_and_nameless_stages_are_kept(tmp_path):
    osm = OsmFixture()
    osm.path_along(10, 100, [0.000, 0.005])
    osm.relation(2, [("w", 10, "")], type="route")  # a nameless section without a route=hiking tag
    route(osm, 4, 11, [0.002, 0.003], network="rwn", name="Ridge Path (wet weather route)")
    members, tags = osm.relations[2]
    osm.relations[2] = ([*members, ("r", 4, "alternative")], tags)
    route(osm, 3, 12, [0.005, 0.010], network="rwn")  # nameless, but a stage: named after its route
    osm.relation(5, [("r", 2, ""), ("r", 3, "")], type="superroute", route="hiking", network="rwn", name="Ridge Path")

    run_plan, _ = plan(osm, tmp_path)

    assert [(p.relation_id, p.stage_ids, p.variant_ids) for p in run_plan.routes] == [(5, [2, 3], [4])]
    assert run_plan.excluded == []


@pytest.mark.skipif(shutil.which("osmium") is None, reason="osmium CLI is not installed")
def test_osmium_tags_filter_keeps_untagged_stage_sub_relations_so_nested_variants_are_discovered(tmp_path):
    osm = OsmFixture()
    osm.path_along(10, 100, [0.000, 0.005])
    osm.path_along(11, 200, [0.002, 0.003])
    osm.path_along(12, 300, [0.005, 0.010])
    # Stage relation has type=route but NO route=hiking tag; it carries an alternative variant relation.
    osm.relation(4, [("w", 11, "")], type="route", route="hiking", name="Ridge Path (wet weather)")
    osm.relation(2, [("w", 10, ""), ("r", 4, "alternative")], type="route", name="Ridge Path (stage 1)")
    osm.relation(3, [("w", 12, "")], type="route", route="hiking", name="Ridge Path (stage 2)")
    osm.relation(5, [("r", 2, ""), ("r", 3, "")], type="superroute", route="hiking", network="rwn", name="Ridge Path")
    # A cycle route also has type=route, and must NOT be discovered as a hiking route.
    osm.path_along(13, 400, [0.010, 0.012])
    osm.relation(6, [("w", 13, "")], type="route", route="bicycle", network="rwn", name="Cycle Track")

    source = osm.write(tmp_path / "extract.osm")
    filtered = extract_route_relations(source, tmp_path / "filtered.osm.pbf")
    relations = load_route_data(filtered).relations
    run_plan = plan_run(run_config(), relations)

    assert [(p.relation_id, p.stage_ids, p.variant_ids) for p in run_plan.routes] == [(5, [2, 3], [4])]
