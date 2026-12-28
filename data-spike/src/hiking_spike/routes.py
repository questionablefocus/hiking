"""Step: identify and stitch the pilot routes, and record what we found about each relation."""

from collections import Counter

import shapely

from .artifacts import write_results, write_stitched_pieces
from .config import PilotRoute, load_pilot_routes, load_published_figures
from .geo import geodesic_distance_m, to_bng
from .osm_model import OsmRelation, OsmRouteData, OsmWay, load_route_data
from .paths import PILOT_ROUTES_PBF
from .stitching import STRATEGIES, RouteMembers, StitchedLine, collect_route_members, main_line_ways, stitch_route

SAC_SCALE_ORDER = [
    "hiking",
    "mountain_hiking",
    "demanding_mountain_hiking",
    "alpine_hiking",
    "demanding_alpine_hiking",
    "difficult_alpine_hiking",
]
SUMMARY_TAGS = ("name", "ref", "network", "operator", "website", "distance", "osmc:symbol", "roundtrip", "symbol")


def stitch_pilot_routes() -> list[dict]:
    data = load_route_data(PILOT_ROUTES_PBF)
    published = load_published_figures()
    results = []
    for route in load_pilot_routes():
        result, chosen_line = analyse_route(route, data, published.get(route.slug, {}))
        write_stitched_pieces(route.slug, chosen_line.strategy, [piece.coords for piece in chosen_line.pieces])
        results.append(result)
        chosen = result["chosen"]
        walking, ferry = chosen["walking_km"], chosen["ferry_km"]
        print(f"{route.name}: {chosen['pieces']} piece(s), {walking} km walking, {ferry} km ferry")
    write_results("routes", results)
    return results


def analyse_route(route: PilotRoute, data: OsmRouteData, published: dict) -> tuple[dict, StitchedLine]:
    relation = data.relations[route.relation_id]
    members = collect_route_members(route.relation_id, data)
    main_ways = main_line_ways(members, data)
    start = (route.start.lon, route.start.lat)
    attempts = {strategy: stitch_route(main_ways, start, strategy) for strategy in STRATEGIES}
    chosen = choose_stitched_line(attempts)

    official_km = published.get("official_distance_km")
    result = {
        "slug": route.slug,
        "name": route.name,
        "relation_id": route.relation_id,
        "relation_type": relation.tags.get("type"),
        "tags": {key: relation.tags[key] for key in SUMMARY_TAGS if key in relation.tags},
        "structure": describe_structure(relation, members, data),
        "stitching": {strategy: summarise_line(line, official_km) for strategy, line in attempts.items()},
        "chosen": summarise_line(chosen, official_km),
        "variants": [describe_variant(variant_id, data, chosen, start) for variant_id in _variant_ids(route, members)],
        "sac_scale_max": max_sac_scale(main_ways),
        "surface_share": surface_share(main_ways),
        "bbox": line_bbox(chosen),
        "official_distance_km": official_km,
        "ends_off_official_m": ends_off_official(route, chosen),
        "source_updated_at": latest_edit(route.relation_id, members, data),
    }
    return result, chosen


def ends_off_official(route: PilotRoute, line: StitchedLine) -> dict[str, int] | None:
    """How far the stitched line starts and ends from the official start and end points (an orientation check)."""
    if not line.pieces:
        return None
    first, last = line.pieces[0].coords[0], line.pieces[-1].coords[-1]
    return {
        "start": round(geodesic_distance_m(first, (route.start.lon, route.start.lat))),
        "end": round(geodesic_distance_m(last, (route.end.lon, route.end.lat))),
    }


def choose_stitched_line(attempts: dict[str, StitchedLine]) -> StitchedLine:
    """Prefer the fewest missing-data gaps, then the least gap distance; on a tie keep member order (it keeps loops)."""
    return min(
        attempts.values(),
        key=lambda line: (len(line.missing_gaps), round(line.total_gap_m), line.strategy != "member-order"),
    )


def describe_structure(relation: OsmRelation, members: RouteMembers, data: OsmRouteData) -> dict:
    stage_names = [
        data.relations[rid].tags.get("name", "") for rid in members.stage_relation_ids if rid in data.relations
    ]
    return {
        "kind": "parent with stage sub-relations" if members.stage_relation_ids else "single relation",
        "stage_count": len(members.stage_relation_ids),
        "stage_names": stage_names,
        "main_way_count": len(members.main_way_ids),
        "unique_main_way_count": len(set(members.main_way_ids)),
        "way_roles": dict(members.way_roles),
        "relation_roles": dict(members.relation_roles),
        "node_members": members.node_member_count,
        "variant_ways_by_role": {role: len(ids) for role, ids in members.variant_way_ids_by_role.items()},
        "variant_relations_in_parent": members.variant_relation_ids,
        "missing_members": members.missing_member_ids,
        "top_level_member_count": len(relation.members),
    }


def summarise_line(line: StitchedLine, official_km: float | None) -> dict:
    walking_km = line.length_m / 1000
    return {
        "strategy": line.strategy,
        "pieces": len(line.pieces),
        "missing_gaps": len(line.missing_gaps),
        "missing_gap_sizes_m": sorted((round(gap.distance_m) for gap in line.missing_gaps), reverse=True),
        "missing_gap_locations": [
            {"lon": round(gap.start[0], 5), "lat": round(gap.start[1], 5), "size_m": round(gap.distance_m)}
            for gap in line.missing_gaps
        ],
        "total_missing_gap_km": round(line.total_gap_m / 1000, 2),
        "ferry_crossings": len(line.ferry_gaps),
        "ferry_km": round(sum(gap.distance_m for gap in line.ferry_gaps) / 1000, 1),
        "walking_m": round(line.length_m),
        "walking_km": round(walking_km, 1),
        "difference_from_official_pct": round(100 * (walking_km - official_km) / official_km, 1)
        if official_km
        else None,
        "piece_lengths_km": [round(piece.length_m / 1000, 2) for piece in line.pieces],
    }


def describe_variant(relation_id: int, data: OsmRouteData, main_line: StitchedLine, start) -> dict:
    relation = data.relations.get(relation_id)
    if relation is None:
        return {"relation_id": relation_id, "missing": True}
    members = collect_route_members(relation_id, data)
    # Inside a variant relation every way is the variant, whatever its role says.
    way_ids = members.main_way_ids + [way_id for ids in members.variant_way_ids_by_role.values() for way_id in ids]
    line = stitch_route([data.ways[way_id] for way_id in dict.fromkeys(way_ids)], start)
    summary = {
        "relation_id": relation_id,
        "name": relation.tags.get("name"),
        "network": relation.tags.get("network"),
        "length_km": round(line.length_m / 1000, 1),
        "pieces": len(line.pieces),
        "ends_distance_from_main_line_m": [],
    }
    if line.pieces:
        main_bng = shapely.MultiLineString([to_bng(piece.coords) for piece in main_line.pieces])
        ends = (line.pieces[0].coords[0], line.pieces[-1].coords[-1])
        summary["ends_distance_from_main_line_m"] = [
            round(main_bng.distance(shapely.Point(to_bng([end])[0]))) for end in ends
        ]
    return summary


def _variant_ids(route: PilotRoute, members: RouteMembers) -> list[int]:
    return list(dict.fromkeys([*members.variant_relation_ids, *route.variant_relation_ids]))


def latest_edit(relation_id: int, members: RouteMembers, data: OsmRouteData) -> str | None:
    timestamps = [data.relations[relation_id].timestamp]
    timestamps += [data.relations[rid].timestamp for rid in members.stage_relation_ids if rid in data.relations]
    timestamps += [data.ways[way_id].timestamp for way_id in members.main_way_ids]
    return max((t for t in timestamps if t), default=None)


def max_sac_scale(ways: list[OsmWay]) -> str | None:
    grades = [way.tags.get("sac_scale") for way in ways if way.tags.get("sac_scale") in SAC_SCALE_ORDER]
    return max(grades, key=SAC_SCALE_ORDER.index) if grades else None


def surface_share(ways: list[OsmWay]) -> dict[str, float]:
    lengths: Counter = Counter()
    for way in {way.id: way for way in ways}.values():
        lengths[way.tags.get("surface", "unknown")] += shapely.LineString(to_bng(way.coords)).length
    total = sum(lengths.values())
    return {surface: round(100 * length / total, 1) for surface, length in lengths.most_common(8)}


def line_bbox(line: StitchedLine) -> list[float]:
    lons = [lon for piece in line.pieces for lon, _ in piece.coords]
    lats = [lat for piece in line.pieces for _, lat in piece.coords]
    return [round(min(lons), 5), round(min(lats), 5), round(max(lons), 5), round(max(lats), 5)]
