"""Join the configured routes of a run config with the production routes code, and report how well they join.

uv run --project pipelines/routes python -I data-spike/d5/routes_report.py <config.json> <output-dir>

Reuses the cached extracts and Copernicus tiles in ~/.cache/hiking-data (run `routes-import --target seed` once
to download them). Writes:
- routes.md: one row per route, stage and variant (pieces, gaps, distance, ascent, countries, ends)
- gaps.md: every missing-data gap, with an OSM link to where it is
- lines.geojson: each route's full-resolution line, for the places analysis (places.py)
"""

import json
import sys
from pathlib import Path

from hiking_routes.cli import DEFAULT_CACHE_DIR
from hiking_routes.config import load_run_config
from hiking_routes.d1_import import Provenance
from hiking_routes.dem import DemSampler, copernicus_tiles_along, prepare_copernicus_mosaics
from hiking_routes.discovery import plan_run
from hiking_routes.elevation import build_profile, climb_with_threshold
from hiking_routes.extract import DownloadedExtract, cut_run_relations, read_route_relations
from hiking_routes.geo import geodesic_distance_m
from hiking_routes.importer import measure_families, stitch_families
from hiking_routes.osm_model import load_route_data
from hiking_routes.route_family import RouteFamily
from hiking_routes.stitching import StitchedLine


def main() -> None:
    config_path, output_dir = Path(sys.argv[1]), Path(sys.argv[2])
    output_dir.mkdir(parents=True, exist_ok=True)
    config = load_run_config(config_path)
    work_dir = DEFAULT_CACHE_DIR / "work" / "d5"
    extracts = [DownloadedExtract(e, DEFAULT_CACHE_DIR / "osm" / e.file_name) for e in config.extracts]
    plan = plan_run(config, read_route_relations(extracts, work_dir), discover=False)
    run_pbf, countries_by_way = cut_run_relations(extracts, plan.relation_ids, work_dir)
    families, _ = stitch_families(plan, load_route_data(run_pbf))
    lines = [piece.coords for family in families for member in family.members for piece in member.line.pieces]
    tiles_dir = DEFAULT_CACHE_DIR / "copernicus-glo30"
    sampler = DemSampler(prepare_copernicus_mosaics(copernicus_tiles_along(lines), tiles_dir))
    output = measure_families(families, sampler, countries_by_way, Provenance("spike", None, "now"))
    rows = {row.id: row for row in output.rows}

    (output_dir / "routes.md").write_text(routes_table(families, rows))
    (output_dir / "gaps.md").write_text(gaps_table(families))
    (output_dir / "climb.md").write_text(climb_table(families, sampler))
    (output_dir / "lines.geojson").write_text(json.dumps(lines_geojson(families)))
    print((output_dir / "routes.md").read_text())


def routes_table(families: list[RouteFamily], rows: dict) -> str:
    lines = [
        "| Route / stage / variant | Relation | Kind | km | OSM `distance` | Pieces | Gaps (total) | Ascent m | "
        "Countries | Start off | End off |",
        "|---|---|---|---|---|---|---|---|---|---|---|",
    ]
    for family in families:
        configured = family.plan.configured
        for member in family.members:
            row = rows[f"osm:relation:{member.relation.id}"]
            gaps = member.line.missing_gaps
            gap_total = f"{len(gaps)} ({sum(g.distance_m for g in gaps) / 1000:.1f} km)" if gaps else "0"
            official = f"{row.distance_official_m / 1000:.0f}" if row.distance_official_m else "-"
            ends = ["", ""]
            if member.kind == "route" and configured:
                ends = [
                    f"{_end_offset_km(member.line, configured.start.lonlat, 0):.1f} km",
                    f"{_end_offset_km(member.line, configured.end.lonlat, -1):.1f} km",
                ]
            lines.append(
                f"| {row.name} | [{member.relation.id}](https://www.openstreetmap.org/relation/{member.relation.id}) "
                f"| {row.kind} | {row.distance_m / 1000:.1f} | {official} | {row.piece_count} | {gap_total} | "
                f"{row.ascent_m} | {', '.join(json.loads(row.countries))} | {ends[0]} | {ends[1]} |"
            )
    return "\n".join(lines) + "\n"


CLIMB_THRESHOLDS_M = (2, 3, 5, 8, 10)


def climb_table(families: list[RouteFamily], sampler: DemSampler) -> str:
    """Ascent of each route (not its stages) at several hysteresis thresholds, on the same 25 m Copernicus profile."""
    header = " | ".join(f"{threshold} m" for threshold in CLIMB_THRESHOLDS_M)
    lines = [f"| Route | km | {header} |", "|---|---|" + "---|" * len(CLIMB_THRESHOLDS_M)]
    for family in families:
        line = family.route.line
        profile = build_profile([piece.coords for piece in line.pieces], sampler)
        ascents = [
            sum(climb_with_threshold(piece, threshold).ascent_m for piece in profile._pieces())
            for threshold in CLIMB_THRESHOLDS_M
        ]
        cells = " | ".join(f"{ascent:,.0f}" for ascent in ascents)
        lines.append(f"| {family.plan.configured.slug} | {line.length_m / 1000:.1f} | {cells} |")
    return "\n".join(lines) + "\n"


def gaps_table(families: list[RouteFamily]) -> str:
    lines = ["| Relation | Name | Gap | Where |", "|---|---|---|---|"]
    for family in families:
        for member in family.members:
            for gap in member.line.missing_gaps:
                lon, lat = (gap.start[0] + gap.end[0]) / 2, (gap.start[1] + gap.end[1]) / 2
                where = f"[{lat:.4f}, {lon:.4f}](https://www.openstreetmap.org/#map=17/{lat:.4f}/{lon:.4f})"
                name = member.relation.tags.get("name", "")
                lines.append(f"| {member.relation.id} | {name} | {gap.distance_m / 1000:.2f} km | {where} |")
    return "\n".join(lines) + "\n"


def lines_geojson(families: list[RouteFamily]) -> dict:
    features = []
    for family in families:
        route = family.route
        features.append(
            {
                "type": "Feature",
                "properties": {"relation_id": route.relation.id, "slug": family.plan.configured.slug},
                "geometry": {
                    "type": "MultiLineString",
                    "coordinates": [list(piece.coords) for piece in route.line.pieces],
                },
            }
        )
    return {"type": "FeatureCollection", "features": features}


def _end_offset_km(line: StitchedLine, point, index: int) -> float:
    pieces = line.pieces
    end = pieces[0].coords[0] if index == 0 else pieces[-1].coords[-1]
    return geodesic_distance_m(end, point) / 1000


if __name__ == "__main__":
    main()
