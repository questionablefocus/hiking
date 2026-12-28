"""A planned route and the rows that hang off it: its stages and its variants, each stitched and in order.

Which relations are stages and variants is decided by the run plan (discovery.py). Here:
- The route is walked from its configured official start or, without one, from the outer end of its first
  main member way (the end not shared with the next way): OSM member order usually starts at one end.
- Each stage and variant is walked in the route's direction and numbered by where it starts along the route.
"""

from dataclasses import dataclass
from typing import Literal

import shapely

from .discovery import RoutePlan
from .geo import MetricProjection
from .osm_model import LonLat, OsmRelation, OsmRouteData, OsmWay
from .stitching import StitchedLine, collect_route_members, stitch_ways

Kind = Literal["route", "stage", "variant"]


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
    route = _stitch_relation(plan.relation_id, "route", data, start)
    if not route.line.pieces:
        raise UnjoinableRouteError(f"relation {plan.relation_id} has no ways to stitch")
    along_route = _PositionAlong(route.line)
    stages = _in_walking_order([_stitch_along(rid, "stage", data, along_route) for rid in plan.stage_ids], along_route)
    variants = _in_walking_order(
        [_stitch_along(rid, "variant", data, along_route) for rid in plan.variant_ids], along_route
    )
    return RouteFamily(plan, route, stages, variants)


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


def _in_walking_order(stitched: list[StitchedRelation | None], along: "_PositionAlong") -> list[StitchedRelation]:
    found = [relation for relation in stitched if relation is not None]
    found.sort(key=lambda relation: (along.distance_to(relation.line.pieces[0].coords[0]), relation.relation.id))
    for position, relation in enumerate(found):
        relation.position = position
    return found


class _PositionAlong:
    """How far along a route's line (in projected metres) the nearest point to a given lon/lat lies."""

    def __init__(self, line: StitchedLine):
        coords = [coord for piece in line.pieces for coord in piece.coords]
        self.projection = MetricProjection.around(coords)
        self.start = line.pieces[0].coords[0]
        self.line = shapely.MultiLineString([self.projection.to_metres(piece.coords) for piece in line.pieces])

    def distance_to(self, point: LonLat) -> float:
        return float(shapely.line_locate_point(self.line, shapely.Point(self.projection.to_metres([point])[0])))
