"""A configured route and the rows that hang off it: its stages and its variants, each stitched and in order.

- Stages are the route's direct stage sub-relations (main roles). Nested parts of a stage stay inside it.
- Variants are relations the route lists with another role (e.g. "alternative"), plus the ones the config names.
- Each stage and variant is walked in the parent's direction and numbered by where it starts along the parent.
"""

from dataclasses import dataclass
from typing import Literal

import shapely

from .config import ConfiguredRoute
from .geo import MetricProjection
from .osm_model import LonLat, OsmRelation, OsmRouteData, OsmWay
from .stitching import StitchedLine, collect_route_members, is_main_role, stitch_ways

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


@dataclass
class RouteFamily:
    configured: ConfiguredRoute
    route: StitchedRelation
    stages: list[StitchedRelation]
    variants: list[StitchedRelation]

    @property
    def members(self) -> list[StitchedRelation]:
        return [self.route, *self.stages, *self.variants]


def stitch_route_family(configured: ConfiguredRoute, data: OsmRouteData) -> RouteFamily:
    if configured.relation_id not in data.relations:
        raise LookupError(f"{configured.name}: relation {configured.relation_id} isn't in the extract")
    route = _stitch_relation(configured.relation_id, "route", data, configured.start.lonlat)
    if not route.line.pieces:
        raise ValueError(f"{configured.name}: relation {configured.relation_id} has no ways to stitch")
    along_route = _PositionAlong(route.line)
    stages = _in_walking_order(
        [_stitch_along(relation_id, "stage", data, along_route) for relation_id in _stage_ids(route.relation)],
        along_route,
    )
    variant_ids = dict.fromkeys([*collect_route_members(route.relation.id, data).variant_relation_ids])
    variant_ids |= dict.fromkeys(configured.variant_relation_ids)
    variants = _in_walking_order(
        [_stitch_along(relation_id, "variant", data, along_route) for relation_id in variant_ids], along_route
    )
    return RouteFamily(configured, route, stages, variants)


def _stage_ids(relation: OsmRelation) -> list[int]:
    return list(
        dict.fromkeys(m.ref for m in relation.members if m.type == "r" and is_main_role(m.role.strip().lower()))
    )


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
