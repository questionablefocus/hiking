"""A run can read several extracts, so a route can cross from one into the next (the Tour du Mont Blanc crosses
France, Italy and Switzerland). Each row lists the countries of the extracts its ways are in.

Needs osmium-tool, as the import does.
"""

import pytest

from hiking_routes.config import Extract
from hiking_routes.d1_import import Provenance
from hiking_routes.discovery import plan_run
from hiking_routes.extract import DownloadedExtract, cut_run_relations, read_route_relations
from hiking_routes.importer import measure_families, stitch_families
from hiking_routes.osm_model import load_route_data

from .dem_fixtures import write_dem
from .osm_fixtures import ROUTE_ID, OsmFixture, configured_route, run_config

BORDER_LON = 0.005
BORDER_NODE_ID = 150


@pytest.fixture
def sampler(tmp_path):
    return write_dem(tmp_path / "dem.tif", lambda lons: 100 + 0 * lons)


def extract_either_side_of_the_border(side: str) -> OsmFixture:
    """Test Way's west stage is in the French extract and its east stage in the Spanish one. As in Geofabrik's
    extracts, both have the superroute and the node on the border."""
    osm = OsmFixture()
    osm.node(BORDER_NODE_ID, BORDER_LON)
    if side == "west":
        osm.path_along(10, 100, [0.000, BORDER_LON])
        osm.relation(2, [("w", 10, "")], type="route", route="hiking", name="Test Way (West)")
    else:
        osm.path_along(11, 200, [BORDER_LON, 0.010])
        osm.relation(3, [("w", 11, "")], type="route", route="hiking", name="Test Way (East)")
    osm.relation(
        ROUTE_ID, [("r", 2, ""), ("r", 3, "")], type="superroute", route="hiking", network="iwn", name="Test Way"
    )
    return osm


def import_from_extracts(tmp_path, sampler, extracts: dict[str, OsmFixture]):
    downloaded = [
        DownloadedExtract(Extract(country, f"test:{country}", f"https://example.com/{country}.osm"), path)
        for country, osm in extracts.items()
        for path in [osm.write(tmp_path / f"{country}.osm")]
    ]
    relations = read_route_relations(downloaded, tmp_path, [ROUTE_ID])
    plan = plan_run(run_config([configured_route()]), relations, discover=False)
    run_pbf, countries_by_way = cut_run_relations(downloaded, plan.relation_ids, tmp_path)
    families, _ = stitch_families(plan, load_route_data(run_pbf))
    output = measure_families(families, sampler, countries_by_way, Provenance("test", None, "2026-12-29T12:00:00Z"))
    return {row.slug: row for row in output.rows}


def test_a_route_crossing_from_one_extract_into_the_next_is_joined_whole(tmp_path, sampler):
    rows = import_from_extracts(
        tmp_path,
        sampler,
        {"fr": extract_either_side_of_the_border("west"), "es": extract_either_side_of_the_border("east")},
    )

    route = rows["test-way"]
    assert route.piece_count == 1
    assert route.distance_m == pytest.approx(700, abs=5)
    assert [rows["test-way-west"].position, rows["test-way-east"].position] == [0, 1]


def test_a_configured_route_is_imported_whatever_its_route_tag_and_its_stages_with_it(tmp_path, sampler):
    """The GM Ringway's superroute is tagged route=walking, which the run's hiking/foot filter leaves out: as a
    configured route it's read anyway, and its foot stages become its stages."""
    extract = extract_either_side_of_the_border("west")
    east = extract_either_side_of_the_border("east")
    extract.nodes |= east.nodes
    extract.ways |= east.ways
    extract.relations[3] = east.relations[3]
    members, tags = extract.relations[ROUTE_ID]
    extract.relations[ROUTE_ID] = (members, {**tags, "route": "walking"})

    rows = import_from_extracts(tmp_path, sampler, {"gb": extract})

    assert rows["test-way"].kind == "route"
    assert [(rows[slug].kind, rows[slug].position) for slug in ("test-way-west", "test-way-east")] == [
        ("stage", 0),
        ("stage", 1),
    ]


def test_each_row_lists_the_countries_its_ways_are_in(tmp_path, sampler):
    rows = import_from_extracts(
        tmp_path,
        sampler,
        {"fr": extract_either_side_of_the_border("west"), "es": extract_either_side_of_the_border("east")},
    )

    assert rows["test-way"].countries == '["es", "fr"]'
    assert rows["test-way-west"].countries == '["fr"]'
    assert rows["test-way-east"].countries == '["es"]'


def test_a_route_inside_one_extract_is_unaffected_by_the_others(tmp_path, sampler):
    whole_route = extract_either_side_of_the_border("west")
    whole_route.path_along(11, 200, [BORDER_LON, 0.010])
    whole_route.relation(3, [("w", 11, "")], type="route", route="hiking", name="Test Way (East)")
    elsewhere = OsmFixture()
    elsewhere.path_along(30, 300, [0.5, 0.6])

    rows = import_from_extracts(tmp_path, sampler, {"fr": whole_route, "es": elsewhere})

    assert rows["test-way"].piece_count == 1
    assert rows["test-way"].countries == '["fr"]'
