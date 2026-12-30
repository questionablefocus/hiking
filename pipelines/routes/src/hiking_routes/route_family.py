"""A planned route and the rows that hang off it: its stages and its variants, each stitched and in order.

Which relations are stages and variants is decided by the run plan (discovery.py). Here:
- The route is walked from its configured official start or, without one, from the outer end of its first
  main member way (the end not shared with the next way): OSM member order usually starts at one end.
- Each stage and variant is walked in the route's direction and numbered by where it starts along the route.
  A loop's line can start anywhere on it, so a loop's stages and variants are numbered from the start of its
  first-listed stage instead (or, for a configured loop, from the stage nearest its configured start).
"""

from dataclasses import dataclass
from typing import Literal

import shapely

from .discovery import RoutePlan
from .geo import MetricProjection, geodesic_distance_m
from .line_ends import configured_line, cut_near_ends
from .osm_model import LonLat, OsmRelation, OsmRouteData, OsmWay
from .stitching import ENDPOINT_MATCH_TOLERANCE_M, Gap, Piece, StitchedLine, collect_route_members, stitch_ways

Kind = Literal["route", "stage", "variant"]

LOOP_CLOSES_WITHIN_M = 50
LOOP_ORIGIN_TOLERANCE_M = 1.0  # so the stage starting at a loop's origin isn't counted a whole lap away
LONE_STAGE_TOLERANCE = 0.01  # a lone stage within 1% of the route's length is the whole route


@dataclass
class StitchedRelation:
    """One future core.routes row: an OSM relation, its stitched line and the ways it was built from."""

    relation: OsmRelation
    kind: Kind
    line: StitchedLine
    ways: list[OsmWay]
    member_relations: list[OsmRelation]  # nested sub-relations, for the latest-edit time
    position: int | None = None

    @property
    def edited_at(self) -> str | None:
        timestamps = [self.relation.timestamp]
        timestamps += [relation.timestamp for relation in self.member_relations]
        timestamps += [way.timestamp for way in self.ways]
        return max((t for t in timestamps if t), default=None)


class UnjoinableRouteError(ValueError):
    """The route has no ways in the extract to stitch into a line."""


@dataclass
class RouteFamily:
    plan: RoutePlan
    route: StitchedRelation
    stages: list[StitchedRelation]
    variants: list[StitchedRelation]

    @property
    def members(self) -> list[StitchedRelation]:
        return [self.route, *self.stages, *self.variants]


def stitch_route_family(plan: RoutePlan, data: OsmRouteData) -> RouteFamily:
    start = plan.configured.start.lonlat if plan.configured else _outer_end_of_first_way(plan.relation_id, data)
    if start is None:
        raise UnjoinableRouteError(f"relation {plan.relation_id} has no ways in the extract")
    if plan.configured and plan.configured.stages_in_member_order:
        return _stitch_stage_by_stage(plan, data, start)
    route = _stitch_relation(plan.relation_id, "route", data, start)
    if not route.line.pieces:
        raise UnjoinableRouteError(f"relation {plan.relation_id} has no ways to stitch")
    if plan.configured:
        route.line = configured_line(route.line, plan.configured)
    along_route = _PositionAlong(route.line)
    stages = [stage for rid in plan.stage_ids if (stage := _stitch_along(rid, "stage", data, along_route))]
    variants = [variant for rid in plan.variant_ids if (variant := _stitch_along(rid, "variant", data, along_route))]
    stages = _without_a_lone_stage_that_is_the_route(stages, route)
    if plan.configured and plan.configured.cut_at_ends:
        for part in (*stages, *variants):
            part.line = cut_near_ends(part.line, plan.configured.start.lonlat, plan.configured.end.lonlat)
    origin = _loop_origin(plan, route, stages)
    return RouteFamily(
        plan, route, _in_walking_order(stages, along_route, origin), _in_walking_order(variants, along_route, origin)
    )


def _stitch_stage_by_stage(plan: RoutePlan, data: OsmRouteData, start: LonLat) -> RouteFamily:
    """A configured route walked stage by stage in the order its relation lists them (stages_in_member_order): each
    stage is stitched from where the last one ended, numbered in that order, and the route's line is theirs end to
    end, with a gap wherever one stage doesn't start where the last ended."""
    stages: list[StitchedRelation] = []
    segments: list[Piece | Gap] = []
    position = start
    for relation_id in plan.stage_ids:
        stage = _stitch_stage(relation_id, data, position)
        if stage is None:
            continue
        stage.position = len(stages)
        stages.append(stage)
        segments = _continued(segments, stage.line.segments, position)
        position = stage.line.pieces[-1].coords[-1]
    if not stages:
        raise UnjoinableRouteError(f"relation {plan.relation_id} has no stages to stitch")
    members = collect_route_members(plan.relation_id, data)
    route_ways = [data.ways[way_id] for way_id in dict.fromkeys(members.main_way_ids)]
    nested = [data.relations[rid] for rid in members.stage_relation_ids if rid in data.relations]
    route_line = StitchedLine("stages-in-member-order", segments)
    route = StitchedRelation(data.relations[plan.relation_id], "route", route_line, route_ways, nested)
    along_route = _PositionAlong(route.line)
    variants = [variant for rid in plan.variant_ids if (variant := _stitch_along(rid, "variant", data, along_route))]
    return RouteFamily(plan, route, stages, _in_walking_order(variants, along_route, None))


def _stitch_stage(relation_id: int, data: OsmRouteData, start: LonLat) -> StitchedRelation | None:
    if relation_id not in data.relations:
        print(f"  WARNING: stage relation {relation_id} isn't in the extract; skipped")
        return None
    stage = _stitch_relation(relation_id, "stage", data, start)
    if not stage.line.pieces:
        print(f"  WARNING: stage relation {relation_id} has no ways to stitch; skipped")
        return None
    return stage


def _continued(segments: list[Piece | Gap], more: list[Piece | Gap], position: LonLat) -> list[Piece | Gap]:
    """The line so far carried on with the next stage's segments: joined where it starts at the line's end, or after
    a missing gap where it doesn't."""
    if not segments:
        return list(more)
    first_piece = more[0]
    distance = geodesic_distance_m(position, first_piece.coords[0])
    if distance <= ENDPOINT_MATCH_TOLERANCE_M:
        return [*segments[:-1], segments[-1].joined(first_piece), *more[1:]]
    return [*segments, Gap(position, first_piece.coords[0], distance), *more]


def _without_a_lone_stage_that_is_the_route(
    stages: list[StitchedRelation], route: StitchedRelation
) -> list[StitchedRelation]:
    """No stages if the only one is the whole route (the Tour du Mont Blanc's relation holds just its "Itinéraire
    principal"): a stage row would repeat the route."""
    if (
        len(stages) == 1
        and abs(stages[0].line.length_m - route.line.length_m) <= LONE_STAGE_TOLERANCE * route.line.length_m
    ):
        return []
    return stages


def _loop_origin(plan: RoutePlan, route: StitchedRelation, stages: list[StitchedRelation]) -> LonLat | None:
    """Where a loop's numbering starts: the start of the stage nearest its configured start, or else of its
    first-listed stage. None for a route that isn't a loop (or has no stages), numbered from its line's start."""
    if not stages or not _is_loop(route):
        return None
    if plan.configured:
        official = plan.configured.start.lonlat
        nearest = min(stages, key=lambda stage: min(geodesic_distance_m(official, c) for c in _coords(stage)))
        return _start_of(nearest)
    return _start_of(stages[0])


def _is_loop(route: StitchedRelation) -> bool:
    coords = _coords(route)
    closes = geodesic_distance_m(coords[0], coords[-1]) <= LOOP_CLOSES_WITHIN_M
    return route.relation.tags.get("roundtrip") == "yes" or closes


def _start_of(stitched: StitchedRelation) -> LonLat:
    return stitched.line.pieces[0].coords[0]


def _coords(stitched: StitchedRelation) -> list[LonLat]:
    return [coord for piece in stitched.line.pieces for coord in piece.coords]


def _outer_end_of_first_way(relation_id: int, data: OsmRouteData) -> LonLat | None:
    way_ids = [way_id for way_id in collect_route_members(relation_id, data).main_way_ids if way_id in data.ways]
    ways = [data.ways[way_id] for way_id in way_ids if len(data.ways[way_id].coords) >= 2]
    if not ways:
        return None
    first = ways[0]
    next_nodes = set(ways[1].node_ids) if len(ways) > 1 else set()
    return first.coords[-1] if first.node_ids[0] in next_nodes else first.coords[0]


def _stitch_relation(relation_id: int, kind: Kind, data: OsmRouteData, start: LonLat) -> StitchedRelation:
    members = collect_route_members(relation_id, data)
    # In a variant relation every way is the variant, whatever its role says.
    way_ids = members.main_way_ids + (members.alternative_way_ids if kind == "variant" else [])
    ways = [data.ways[way_id] for way_id in dict.fromkeys(way_ids)]
    nested = [data.relations[rid] for rid in members.stage_relation_ids if rid in data.relations]
    return StitchedRelation(data.relations[relation_id], kind, stitch_ways(ways, start), ways, nested)


def _stitch_along(relation_id: int, kind: Kind, data: OsmRouteData, along: "_PositionAlong") -> StitchedRelation | None:
    """Stitch a stage or variant so it runs in the same direction as the route it belongs to."""
    if relation_id not in data.relations:
        print(f"  WARNING: {kind} relation {relation_id} isn't in the extract; skipped")
        return None
    stitched = _stitch_relation(relation_id, kind, data, along.start)
    if not stitched.line.pieces:
        print(f"  WARNING: {kind} relation {relation_id} has no ways to stitch; skipped")
        return None
    first, last = stitched.line.pieces[0].coords[0], stitched.line.pieces[-1].coords[-1]
    if along.distance_to(last) < along.distance_to(first):
        stitched = _stitch_relation(relation_id, kind, data, last)
    return stitched


def _in_walking_order(
    relations: list[StitchedRelation], along: "_PositionAlong", loop_origin: LonLat | None
) -> list[StitchedRelation]:
    origin_m = along.distance_to(loop_origin) if loop_origin else None
    in_order = sorted(
        relations, key=lambda relation: (along.walked_to(_start_of(relation), origin_m), relation.relation.id)
    )
    for position, relation in enumerate(in_order):
        relation.position = position
    return in_order


class _PositionAlong:
    """How far along a route's line (in projected metres) the nearest point to a given lon/lat lies."""

    def __init__(self, line: StitchedLine):
        coords = [coord for piece in line.pieces for coord in piece.coords]
        self.projection = MetricProjection.around(coords)
        self.start = line.pieces[0].coords[0]
        self.line = shapely.MultiLineString([self.projection.to_metres(piece.coords) for piece in line.pieces])

    def distance_to(self, point: LonLat) -> float:
        return float(shapely.line_locate_point(self.line, shapely.Point(self.projection.to_metres([point])[0])))

    def walked_to(self, point: LonLat, loop_origin_m: float | None) -> float:
        """The distance to the point from where walking is counted: the line's start, or round a loop from its
        origin."""
        if loop_origin_m is None:
            return self.distance_to(point)
        return (self.distance_to(point) - loop_origin_m + LOOP_ORIGIN_TOLERANCE_M) % self.line.length
