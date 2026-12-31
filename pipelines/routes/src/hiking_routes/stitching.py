"""Join the member ways of an OSM route relation into continuous lines in walking order.

Two ways of building pieces are compared, and the one with fewer holes wins:

- member order: walk the relation's members in the order they are listed, flipping each way so it
  connects to the end of the line so far. Keeps loops and there-and-back sections, but breaks
  wherever the members are badly sorted.
- graph: split the ways at shared nodes, and in each connected component take the longest path.
  Copes with unsorted members, spurs and doubled paths, but drops loops (it only keeps one side).

Pieces are then put in walking order from the official start, always joining the nearest free piece
end and recording the gap jumped at each join. Finally the line is cut wherever it rides a ferry way,
so pieces are walkable and ferries become typed gaps. Evidence: docs/research/phase-0-spike-findings.md §2.
"""

import heapq
from collections import Counter, defaultdict
from collections.abc import Callable
from dataclasses import dataclass, field
from itertools import groupby, pairwise

import numpy as np

from .geo import geodesic_length_m, haversine_m
from .osm_model import LonLat, OsmRouteData, OsmWay

MAIN_ROLES = {"", "main", "route", "forward", "backward", "section", "stage", "part"}
ENDPOINT_MATCH_TOLERANCE_M = 1.0


def is_main_role(role: str) -> bool:
    """Main line roles. "main:first"/"main:last" appear on the Coast to Coast. Every other role is a variant."""
    return role in MAIN_ROLES or role.startswith("main:")


@dataclass
class RouteMembers:
    """A relation's members, collected through any stage sub-relations, in member order."""

    main_way_ids: list[int] = field(default_factory=list)
    alternative_way_ids: list[int] = field(default_factory=list)
    stage_relation_ids: list[int] = field(default_factory=list)
    variant_relation_ids: list[int] = field(default_factory=list)
    missing_member_ids: list[str] = field(default_factory=list)


@dataclass
class Piece:
    """A continuous walked stretch of the route."""

    node_ids: list[int]
    coords: list[LonLat]

    @classmethod
    def from_way(cls, way: OsmWay, reverse: bool = False) -> "Piece":
        piece = cls(list(way.node_ids), list(way.coords))
        return piece.reversed() if reverse else piece

    def reversed(self) -> "Piece":
        return Piece(self.node_ids[::-1], self.coords[::-1])

    def joined(self, other: "Piece") -> "Piece":
        """This piece followed by one that starts where it ends (drop the shared node only when both share it)."""
        if self.node_ids[-1] == other.node_ids[0]:
            return Piece(self.node_ids + other.node_ids[1:], self.coords + other.coords[1:])
        return Piece(self.node_ids + other.node_ids, self.coords + other.coords)

    @property
    def length_m(self) -> float:
        return geodesic_length_m(self.coords)


@dataclass(frozen=True)
class Gap:
    """A break between pieces: a hole in the OSM data ("missing") or a crossing on a ferry way ("ferry")."""

    start: LonLat
    end: LonLat
    distance_m: float
    kind: str = "missing"


@dataclass
class StitchedLine:
    """The route as an ordered list of walked pieces and the gaps between them."""

    strategy: str
    segments: list[Piece | Gap]

    @property
    def pieces(self) -> list[Piece]:
        return [segment for segment in self.segments if isinstance(segment, Piece)]

    @property
    def missing_gaps(self) -> list[Gap]:
        return [segment for segment in self.segments if isinstance(segment, Gap) and segment.kind == "missing"]

    @property
    def ferry_gaps(self) -> list[Gap]:
        return [segment for segment in self.segments if isinstance(segment, Gap) and segment.kind == "ferry"]

    @property
    def length_m(self) -> float:
        return sum(piece.length_m for piece in self.pieces)

    @property
    def total_gap_m(self) -> float:
        return sum(gap.distance_m for gap in self.missing_gaps)


def stitch_ways(ways: list[OsmWay], start: LonLat) -> StitchedLine:
    """Join the ways from start with both strategies, and keep the better line."""
    return choose_stitched_line([stitch_route(ways, start, strategy) for strategy in STRATEGIES])


def choose_stitched_line(attempts: list[StitchedLine]) -> StitchedLine:
    """Prefer lines that keep at least half the longest attempt's walked length, then the fewest missing-data gaps,
    then the least gap distance, then the most walked length; on a tie keep member order (it keeps loops)."""
    max_length = max((line.length_m for line in attempts), default=0.0)
    return min(
        attempts,
        key=lambda line: (
            line.length_m == 0 or line.length_m < 0.5 * max_length,
            len(line.missing_gaps),
            round(line.total_gap_m),
            -round(line.length_m),
            line.strategy != "member-order",
        ),
    )


def collect_route_members(relation_id: int, data: OsmRouteData) -> RouteMembers:
    members = RouteMembers()
    _collect_members_recursively(relation_id, data, members, visited=set())
    return members


def _collect_members_recursively(
    relation_id: int, data: OsmRouteData, members: RouteMembers, visited: set[int]
) -> None:
    if relation_id in visited:
        return
    visited.add(relation_id)
    relation = data.relations.get(relation_id)
    if relation is None:
        members.missing_member_ids.append(f"r{relation_id}")
        return
    for member in relation.members:
        role = member.role.strip().lower()
        if member.type == "w":
            if member.ref not in data.ways:
                members.missing_member_ids.append(f"w{member.ref}")
            elif is_main_role(role):
                members.main_way_ids.append(member.ref)
            else:
                members.alternative_way_ids.append(member.ref)
        elif member.type == "r":
            if is_main_role(role):
                members.stage_relation_ids.append(member.ref)
                _collect_members_recursively(member.ref, data, members, visited)
            else:
                members.variant_relation_ids.append(member.ref)


def stitch_in_member_order(ways: list[OsmWay]) -> list[Piece]:
    pieces: list[Piece] = []
    current: Piece | None = None
    current_is_single_way = False
    for way in ways:
        if len(way.node_ids) < 2:
            continue
        first, last = way.node_ids[0], way.node_ids[-1]
        if current is not None and current.node_ids[-1] in (first, last):
            current = current.joined(Piece.from_way(way, reverse=current.node_ids[-1] == last))
        elif current is not None and current_is_single_way and current.node_ids[0] in (first, last):
            current = current.reversed()
            current = current.joined(Piece.from_way(way, reverse=current.node_ids[-1] == last))
        else:
            if current is not None:
                pieces.append(current)
            current = Piece.from_way(way)
            current_is_single_way = True
            continue
        current_is_single_way = False
    if current is not None:
        pieces.append(current)
    return pieces


@dataclass(frozen=True)
class _Edge:
    way_id: int
    node_ids: tuple[int, ...]
    coords: tuple[LonLat, ...]
    length_m: float


def stitch_by_graph(ways: list[OsmWay]) -> list[Piece]:
    edges = _split_ways_at_shared_nodes(ways)
    adjacency: dict[int, list[int]] = defaultdict(list)
    for index, edge in enumerate(edges):
        adjacency[edge.node_ids[0]].append(index)
        adjacency[edge.node_ids[-1]].append(index)

    pieces: list[Piece] = []
    visited_nodes: set[int] = set()
    for seed in adjacency:  # in way order, so components come out roughly in member order
        if seed in visited_nodes:
            continue
        distances, _ = _shortest_paths(seed, edges, adjacency)
        visited_nodes |= distances.keys()
        far_end = max(distances, key=distances.get)
        distances, previous_edge = _shortest_paths(far_end, edges, adjacency)
        other_end = max(distances, key=distances.get)
        if other_end != far_end:
            pieces.append(_piece_from_path(far_end, other_end, previous_edge, edges))
        else:
            loop_edges = [edges[i] for i in dict.fromkeys(adjacency[far_end]) if len(edges[i].node_ids) >= 2]
            if loop_edges:
                longest = max(loop_edges, key=lambda edge: edge.length_m)
                pieces.append(Piece(list(longest.node_ids), list(longest.coords)))
    return pieces


def _split_ways_at_shared_nodes(ways: list[OsmWay]) -> list[_Edge]:
    unique_ways = {way.id: way for way in ways if len(way.node_ids) >= 2}
    node_use = Counter(node for way in unique_ways.values() for node in set(way.node_ids))
    edges = []
    for way in unique_ways.values():
        start = 0
        for index in range(1, len(way.node_ids)):
            is_last = index == len(way.node_ids) - 1
            if is_last or node_use[way.node_ids[index]] > 1:
                coords = tuple(way.coords[start : index + 1])
                edges.append(_Edge(way.id, tuple(way.node_ids[start : index + 1]), coords, geodesic_length_m(coords)))
                start = index
    return edges


def _shortest_paths(source: int, edges: list[_Edge], adjacency: dict[int, list[int]]):
    distances = {source: 0.0}
    previous_edge: dict[int, int] = {}
    queue = [(0.0, source)]
    while queue:
        distance, node = heapq.heappop(queue)
        if distance > distances[node]:
            continue
        for edge_index in adjacency[node]:
            edge = edges[edge_index]
            neighbour = edge.node_ids[-1] if edge.node_ids[0] == node else edge.node_ids[0]
            candidate = distance + edge.length_m
            if candidate < distances.get(neighbour, float("inf")):
                distances[neighbour] = candidate
                previous_edge[neighbour] = edge_index
                heapq.heappush(queue, (candidate, neighbour))
    return distances, previous_edge


def _piece_from_path(source: int, target: int, previous_edge: dict[int, int], edges: list[_Edge]) -> Piece:
    path: list[Piece] = []
    node = target
    while node != source:
        edge = edges[previous_edge[node]]
        forwards = edge.node_ids[-1] == node
        path.append(
            Piece(list(edge.node_ids), list(edge.coords))
            if forwards
            else Piece(list(edge.node_ids[::-1]), list(edge.coords[::-1]))
        )
        node = edge.node_ids[0] if forwards else edge.node_ids[-1]
    piece = path.pop()
    while path:
        piece = piece.joined(path.pop())
    return piece


def order_pieces(pieces: list[Piece], start: LonLat, strategy: str) -> StitchedLine:
    """Walk from the official start, always joining the nearest free piece end.

    Ends within a metre are joined into one piece; anything further apart is recorded as a missing gap.
    Ties go to the piece listed first, so a loop that starts and ends at a junction is still walked
    where the relation lists it.
    """
    remaining = dict(enumerate(pieces))
    segments: list[Piece | Gap] = []
    position = start
    while remaining:
        index, reverse, distance = _nearest_piece_end(position, remaining)
        piece = remaining.pop(index)
        piece = piece.reversed() if reverse else piece
        if not segments:
            segments.append(piece)
        elif distance <= ENDPOINT_MATCH_TOLERANCE_M:
            segments[-1] = segments[-1].joined(piece)
        else:
            segments += [Gap(position, piece.coords[0], distance), piece]
        position = piece.coords[-1]
    return StitchedLine(strategy=strategy, segments=segments)


def _nearest_piece_end(position: LonLat, remaining: dict[int, Piece]) -> tuple[int, bool, float]:
    indexes = list(remaining)
    ends = np.array([[remaining[i].coords[0], remaining[i].coords[-1]] for i in indexes])  # (n, 2 ends, lon/lat)
    distances = haversine_m(position, ends)
    rounded = np.round(distances / ENDPOINT_MATCH_TOLERANCE_M)
    best_row, best_end = min(np.ndindex(rounded.shape), key=lambda cell: (rounded[cell], cell[0]))
    return indexes[best_row], bool(best_end), float(distances[best_row, best_end])


def split_at_ferries(line: StitchedLine, ferry_ways: list[OsmWay]) -> StitchedLine:
    """Cut every piece wherever it rides a ferry way, turning the crossing into a ferry gap."""
    ferry_edges = {pair for way in ferry_ways for a, b in pairwise(way.node_ids) for pair in ((a, b), (b, a))}
    segments: list[Piece | Gap] = []
    for segment in line.segments:
        segments += _split_piece_at_ferries(segment, ferry_edges) if isinstance(segment, Piece) else [segment]
    return StitchedLine(strategy=line.strategy, segments=segments)


def _split_piece_at_ferries(piece: Piece, ferry_edges: set[tuple[int, int]]) -> list[Piece | Gap]:
    segments: list[Piece | Gap] = []
    steps = range(len(piece.node_ids) - 1)
    for on_ferry, run in groupby(steps, key=lambda i: (piece.node_ids[i], piece.node_ids[i + 1]) in ferry_edges):
        indexes = list(run)
        first, last = indexes[0], indexes[-1] + 1
        coords = piece.coords[first : last + 1]
        if on_ferry:
            segments.append(Gap(coords[0], coords[-1], geodesic_length_m(coords), "ferry"))
        else:
            segments.append(Piece(piece.node_ids[first : last + 1], coords))
    return segments


STRATEGIES: dict[str, Callable[[list[OsmWay]], list[Piece]]] = {
    "member-order": stitch_in_member_order,
    "graph": stitch_by_graph,
}


def stitch_route(ways: list[OsmWay], start: LonLat, strategy: str = "graph") -> StitchedLine:
    """Join the ways into pieces, put them in walking order from start, and cut out ferry crossings."""
    line = order_pieces(STRATEGIES[strategy](ways), start, strategy)
    line = split_at_ferries(line, [way for way in ways if way.tags.get("route") == "ferry"])
    return StitchedLine(strategy, _without_end_gaps(line.segments))


def _without_end_gaps(segments: list[Piece | Gap]) -> list[Piece | Gap]:
    """A ferry ridden before the first or after the last walked piece is beyond the route's ends, so drop it."""
    piece_indexes = [i for i, segment in enumerate(segments) if isinstance(segment, Piece)]
    return segments[piece_indexes[0] : piece_indexes[-1] + 1] if piece_indexes else []
