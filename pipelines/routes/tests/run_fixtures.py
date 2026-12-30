"""A small run built end to end from OSM fixtures: Test Way, its two stages and a variant."""

from hiking_routes.d1_import import Provenance
from hiking_routes.discovery import plan_run
from hiking_routes.importer import RunFiles, RunOutput, measure_families, stitch_families, write_run_files
from hiking_routes.osm_model import load_route_data

from .osm_fixtures import ROUTE_ID, OsmFixture, configured_route, run_config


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


def rename_relation(osm: OsmFixture, relation_id: int, name: str) -> OsmFixture:
    members, tags = osm.relations[relation_id]
    osm.relations[relation_id] = (members, {**tags, "name": name})
    return osm


def build_test_run(osm: OsmFixture, tmp_path, sampler, routes=None, imported_at="2026-12-28T12:00:00Z", exclusions=()):
    """Rows and R2 objects for the fixture, as build_run would produce them from an extract."""
    data = load_route_data(osm.write(tmp_path / "route.osm"))
    config = run_config(routes or [configured_route()], exclusions=exclusions)
    provenance = Provenance(config.source, source_timestamp="2026-12-27T21:21:36Z", started_at=imported_at)
    families, _ = stitch_families(plan_run(config, data.relations, discover=False), data)
    countries_by_way = dict.fromkeys(data.ways, ("gb",))
    output: RunOutput = measure_families(families, sampler, countries_by_way, provenance)
    files: RunFiles = write_run_files(output, tmp_path / f"run-{imported_at}")
    return output, files
