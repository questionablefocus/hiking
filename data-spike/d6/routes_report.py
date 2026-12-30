"""Join the US long trails with the production routes code, and report how well they join, their climb, and how
big their R2 objects are.

uv run --project pipelines/routes python -I data-spike/d6/routes_report.py <config.json> <output-dir>

Reads the state extracts cached in ~/.cache/hiking-data/osm (data-spike/d6/FINDINGS.md says how to fetch them).
Writes the D5 report's tables (routes.md, gaps.md, climb.md, lines.geojson; data-spike/d5/routes_report.py) plus:
- sizes.md: each route's geometry, elevation profile and overview line, raw and gzipped
- timings.json: how long each step took, and how many Copernicus tiles the lines need

Unlike the production import, heights come from the Copernicus tiles the lines pass through, not every tile in
each route's bounding box: the boxes of three 4,000 km trails cover about 500 tiles (see FINDINGS.md §4).
"""

import gzip
import json
import math
import sys
import time
from pathlib import Path

from hiking_routes.cli import DEFAULT_CACHE_DIR
from hiking_routes.config import load_run_config
from hiking_routes.d1_import import Provenance
from hiking_routes.dem import DemSampler, copernicus_tile_names, prepare_copernicus_mosaics
from hiking_routes.discovery import plan_run
from hiking_routes.extract import DownloadedExtract, cut_run_relations, read_route_relations
from hiking_routes.importer import _bbox, measure_families, stitch_families
from hiking_routes.osm_model import load_route_data
from hiking_routes.overview import LINE_COORDINATE_DECIMALS, LINE_TOLERANCE_M
from hiking_routes.r2_objects import compact_json, simplified_line

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "d5"))
from routes_report import climb_table, gaps_table, lines_geojson, routes_table

TILE_CHUNK_POINTS = 200  # a box per 200 vertices of line keeps the tiles to those the line passes through


def main() -> None:
    config_path, output_dir = Path(sys.argv[1]), Path(sys.argv[2])
    output_dir.mkdir(parents=True, exist_ok=True)
    timings: dict[str, float | int] = {}
    clock = time.monotonic()

    def lap(step: str) -> None:
        nonlocal clock
        timings[step] = round(time.monotonic() - clock, 1)
        clock = time.monotonic()
        print(f"{step}: {timings[step]} s")

    config = load_run_config(config_path)
    work_dir = DEFAULT_CACHE_DIR / "work" / "d6"
    extracts = [DownloadedExtract(e, DEFAULT_CACHE_DIR / "osm" / e.file_name) for e in config.extracts]
    relations = read_route_relations(extracts, work_dir)
    lap("find route relations in every extract")
    plan = plan_run(config, relations, discover=False)
    run_pbf, countries_by_way = cut_run_relations(extracts, plan.relation_ids, work_dir)
    lap("cut and merge the planned relations")
    families, _ = stitch_families(plan, load_route_data(run_pbf))
    lap("stitch")

    line_boxes = [box for family in families for member in family.members for box in line_chunk_boxes(member)]
    tile_names = {name for box in line_boxes for name in copernicus_tile_names(box)}
    bbox_tile_names = {name for family in families for name in copernicus_tile_names(_bbox(family.route))}
    timings["tiles_along_lines"] = len(tile_names)
    timings["tiles_in_route_bounding_boxes"] = len(bbox_tile_names)
    sampler = DemSampler(prepare_copernicus_mosaics(line_boxes, DEFAULT_CACHE_DIR / "copernicus-glo30"))
    lap("download and mosaic Copernicus tiles")
    output = measure_families(families, sampler, countries_by_way, Provenance("spike", None, "now"))
    lap("measure (profiles and rows)")
    rows = {row.id: row for row in output.rows}

    (output_dir / "routes.md").write_text(routes_table(families, rows))
    (output_dir / "gaps.md").write_text(gaps_table(families))
    (output_dir / "climb.md").write_text(climb_table(families, sampler))
    lap("climb at several thresholds")
    (output_dir / "lines.geojson").write_text(json.dumps(lines_geojson(families)))
    (output_dir / "sizes.md").write_text(sizes_table(families, output.objects))
    (output_dir / "walking.md").write_text(walking_table(families, output.objects))
    (output_dir / "timings.json").write_text(json.dumps(timings, indent=1))
    print((output_dir / "routes.md").read_text())
    print((output_dir / "sizes.md").read_text())


def line_chunk_boxes(member) -> list[tuple[float, float, float, float]]:
    boxes = []
    for piece in member.line.pieces:
        coords = list(piece.coords)
        for start in range(0, len(coords), TILE_CHUNK_POINTS):
            chunk = coords[start : start + TILE_CHUNK_POINTS + 1]
            lons, lats = [lon for lon, _ in chunk], [lat for _, lat in chunk]
            boxes.append((min(lons), min(lats), max(lons), max(lats)))
    return boxes


def sizes_table(families, objects) -> str:
    by_key = {obj.key: obj.body for obj in objects}
    lines = [
        "| Route | Profile samples | Geometry KB (gzip) | Profile KB (gzip) | Overview line KB (gzip) |",
        "|---|---|---|---|---|",
    ]
    for family in families:
        route_id = family.route.relation.id
        geometry = by_key[f"routes/osm-relation-{route_id}/geometry.geojson"]
        profile = by_key[f"routes/osm-relation-{route_id}/profile.json"]
        overview_line = compact_json(
            [
                simplified_line(piece.coords, LINE_TOLERANCE_M, LINE_COORDINATE_DECIMALS)
                for piece in family.route.line.pieces
            ]
        )
        samples = len(json.loads(profile)["distances_m"])
        lines.append(
            f"| {family.plan.configured.slug} | {samples:,} | {_kb(geometry)} | {_kb(profile)} | {_kb(overview_line)} |"
        )
    return "\n".join(lines) + "\n"


DAILY_WALKING_HOURS = 5.5  # app/lib/walking-time.ts


def tobler_hours(profile: dict) -> float:
    """Walking hours by Tobler's function over each 25 m segment, as app/lib/walking-time.ts does."""
    distances, heights = profile["distances_m"], profile["elevations_m"]
    seconds = 0.0
    for index in range(1, len(distances)):
        run = distances[index] - distances[index - 1]
        if run <= 0 or heights[index] is None or heights[index - 1] is None:
            continue
        speed_kmh = 6 * math.exp(-3.5 * abs((heights[index] - heights[index - 1]) / run + 0.05))
        seconds += run / 1000 / speed_kmh * 3600
    return seconds / 3600


def walking_table(families, objects) -> str:
    """Walking hours for each route and stage, and the days the app's 5.5 h a day budget recommends."""
    by_key = {obj.key: obj.body for obj in objects}
    lines = ["| Route / stage | km | Walking hours | Days at 5.5 h | km per walking hour |", "|---|---|---|---|---|"]
    for family in families:
        for member in family.members:
            if member.kind == "variant":
                continue
            profile = json.loads(by_key[f"routes/osm-relation-{member.relation.id}/profile.json"])
            hours = tobler_hours(profile)
            km = member.line.length_m / 1000
            name = member.relation.tags.get("description") or member.relation.tags.get("name")
            label = f"**{family.plan.configured.slug}**" if member.kind == "route" else f"{name}"
            lines.append(
                f"| {label} | {km:,.1f} | {hours:,.0f} | {math.ceil(hours / DAILY_WALKING_HOURS)} | {km / hours:.2f} |"
            )
    return "\n".join(lines) + "\n"


def _kb(body: bytes) -> str:
    return f"{len(body) / 1000:,.0f} ({len(gzip.compress(body)) / 1000:,.0f})"


if __name__ == "__main__":
    main()
