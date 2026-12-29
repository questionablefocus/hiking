"""Each run writes a data quality report: what was excluded, and what was imported with problems."""

from hiking_routes.d1_import import Provenance
from hiking_routes.discovery import plan_run
from hiking_routes.importer import measure_families, stitch_families, write_run_files
from hiking_routes.osm_model import load_route_data

from .dem_fixtures import write_dem
from .osm_fixtures import OsmFixture, run_config


def report_for(osm: OsmFixture, tmp_path) -> str:
    data = load_route_data(osm.write(tmp_path / "routes.osm"))
    config = run_config()
    run_plan = plan_run(config, data.relations)
    families, failed = stitch_families(run_plan, data)
    sampler = write_dem(tmp_path / "dem.tif", lambda lons: 100 + 0 * lons)
    countries_by_way = {way_id: ["gb"] for way_id in data.ways}
    output = measure_families(families, sampler, countries_by_way, Provenance("test", None, "2026-12-28T12:00:00Z"))
    output.excluded = [*run_plan.excluded, *failed]
    return write_run_files(output, tmp_path / "run").quality_report.read_text()


def section(report: str, title: str) -> str:
    start = report.index(f"## {title}")
    end = report.find("\n## ", start + 1)
    return report[start : end if end != -1 else None]


def test_the_report_lists_exclusions_and_imported_routes_with_problems(tmp_path):
    osm = OsmFixture()
    osm.path_along(10, 100, [0.000, 0.020])
    osm.path_along(11, 200, [0.042, 0.062])  # 1.5 km on from the first way: a big hole, but less than walked
    osm.relation(1, [("w", 10, ""), ("w", 11, "")], type="route", route="hiking", network="rwn", name="Gappy Way")
    osm.path_along(12, 300, [0.070, 0.080])
    osm.relation(2, [("w", 12, "")], type="route", route="hiking", network="rwn", ref="R2", distance="2 km")
    osm.relation(3, [("w", 999, "")], type="route", route="hiking", network="rwn", name="Off The Map")
    osm.relation(4, [("w", 12, "")], type="route", route="hiking", network="rwn")
    osm.path_along(13, 400, [0.100, 0.101])
    osm.path_along(14, 500, [0.130, 0.131])
    osm.relation(5, [("w", 13, ""), ("w", 14, "")], type="route", route="hiking", network="rwn", name="Two Stubs")

    report = report_for(osm, tmp_path)

    assert "| rwn | 2 | 0 | 0 | 2 |" in report
    excluded = section(report, "Excluded (3)")
    assert "relation/5" in excluded and "mostly holes" in excluded
    assert "[Off The Map](https://www.openstreetmap.org/relation/3) | failed to join" in excluded
    assert "relation/4" in excluded and "no name or ref" in excluded
    assert "Gappy Way" in section(report, "Not joined into one line (1)")
    assert "Gappy Way" in section(report, "Holes over 1 km (1)")
    assert "`r2`" in section(report, "Distance more than 10% off the OSM distance tag (1)")
    assert "`r2`" in section(report, "Missing names (1)")
    assert section(report, "More than 5 pieces (0)").strip().endswith("None.")
