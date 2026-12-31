"""Where a configured route's line begins and ends, when OSM's relation doesn't match the official walk.

- Cut at the configured ends (`cut_at_ends`): the Camino del Norte's relation starts in Bayonne, 42 km before the
  official start at Irún, and the central Camino Portugués's starts 115 km south of Porto.
- Start a loop at the configured start: the Tour du Mont Blanc is walked from Les Houches, but its relation's line
  begins wherever its first way is.
- Continue along another route (`continues_along`): the Norte and the Primitivo end where they join the Camino
  Francés (at Arzúa and Melide); pilgrims walk on along the Francés to Santiago.

Each works on the stitched line only. Stages and variants keep their own lines, and are numbered by where they
start along the route's line as it ends up.
"""

import numpy as np

from .config import ConfiguredRoute
from .geo import haversine_m
from .osm_model import LonLat
from .stitching import ENDPOINT_MATCH_TOLERANCE_M, Gap, Piece, StitchedLine

CUT_NEAR_M = 500.0  # a stage or variant is cut at a route's configured end only if it passes this close to it
LOOP_CLOSURE_M = 100.0  # a single piece whose ends are this close is a loop
CONTINUATION_JOIN_M = 50.0  # closer than this, the continuation joins the line; further, it's a missing gap


def configured_line(line: StitchedLine, configured: ConfiguredRoute) -> StitchedLine:
    """A configured route's line, cut at its ends if the config asks, and a loop started at its start."""
    if configured.cut_at_ends:
        line = cut_at_ends(line, configured.start.lonlat, configured.end.lonlat, label=configured.slug)
    return start_loop_at(line, configured.start.lonlat)


def cut_near_ends(line: StitchedLine, start: LonLat, end: LonLat) -> StitchedLine:
    """A stage's or variant's line, cut where it passes the route's configured start or end, so a stage that runs
    on past them (the Norte's first stage starts in Bayonne, like its relation) matches the route. A line that
    doesn't come within CUT_NEAR_M of an end isn't cut there, and one that would be cut away entirely is kept."""
    vertices = _vertices(line)
    first = _nearest(vertices, start)
    if _distance_m(vertices[first][2], start) > CUT_NEAR_M:
        first = 0
    last = first + _nearest(vertices[first:], end)
    if _distance_m(vertices[last][2], end) > CUT_NEAR_M:
        last = len(vertices) - 1
    cut = _between(line, vertices[first], vertices[last])
    return cut if cut.pieces else line


def _distance_m(a: LonLat, b: LonLat) -> float:
    return float(haversine_m(a, np.array([b]))[0])


def cut_at_ends(line: StitchedLine, start: LonLat, end: LonLat, *, label: str | None = None) -> StitchedLine:
    """The line from its point nearest start to its point after that nearest end."""
    vertices = _vertices(line)
    first = _nearest(vertices, start)
    last = first + _nearest(vertices[first:], end)
    cut = _between(line, vertices[first], vertices[last])
    if not cut.pieces:
        target = f" for {label}" if label else ""
        raise ValueError(f"cut_at_ends left no pieces{target} between start {start} and end {end}")
    return cut


def start_loop_at(line: StitchedLine, start: LonLat) -> StitchedLine:
    """A loop (one piece whose ends meet) rotated to begin at its point nearest start. Anything else is unchanged."""
    if len(line.segments) != 1:
        return line
    piece = line.segments[0]
    gap_m = float(haversine_m(piece.coords[0], np.array([piece.coords[-1]]))[0])
    if gap_m > LOOP_CLOSURE_M:
        return line
    i = _nearest(_vertices(line), start)  # one piece, so a vertex's index is its coordinate's
    closes_on_itself = piece.node_ids[0] == piece.node_ids[-1]
    head = slice(1, i + 1) if closes_on_itself else slice(0, i + 1)
    rotated = Piece(piece.node_ids[i:] + piece.node_ids[head], piece.coords[i:] + piece.coords[head])
    return StitchedLine(line.strategy, [rotated])


def continued_along(line: StitchedLine, other: StitchedLine) -> StitchedLine:
    """The line, then the other route's line from its point nearest this line's end to the other's end."""
    end = line.pieces[-1].coords[-1]
    vertices = _vertices(other)
    joining = vertices[_nearest(vertices, end)]
    tail = _between(other, joining, vertices[-1]).segments
    if not tail:
        return line
    segments: list[Piece | Gap] = list(line.segments)
    distance_m = float(haversine_m(end, np.array([tail[0].coords[0]]))[0])
    if distance_m <= CONTINUATION_JOIN_M:
        first_tail = tail[0]
        if distance_m <= ENDPOINT_MATCH_TOLERANCE_M:
            segments[-1] = Piece(
                segments[-1].node_ids + first_tail.node_ids[1:],
                segments[-1].coords + first_tail.coords[1:],
            )
        else:
            segments[-1] = Piece(
                segments[-1].node_ids + first_tail.node_ids,
                segments[-1].coords + first_tail.coords,
            )
        segments += tail[1:]
    else:
        segments += [Gap(end, tail[0].coords[0], distance_m), *tail]
    return StitchedLine(line.strategy, segments)


Vertex = tuple[int, int, LonLat]  # (segment index, coordinate index, position) of a point on one of the pieces


def _vertices(line: StitchedLine) -> list[Vertex]:
    return [
        (segment_index, coord_index, coord)
        for segment_index, segment in enumerate(line.segments)
        if isinstance(segment, Piece)
        for coord_index, coord in enumerate(segment.coords)
    ]


def _nearest(vertices: list[Vertex], point: LonLat) -> int:
    """The index into vertices of the one nearest point (the first, on a tie)."""
    return int(np.argmin(haversine_m(point, np.array([coord for _, _, coord in vertices]))))


def _between(line: StitchedLine, first: Vertex, last: Vertex) -> StitchedLine:
    """The part of the line from one vertex to a later one, gaps between them kept."""
    segments: list[Piece | Gap] = []
    for segment_index in range(first[0], last[0] + 1):
        segment = line.segments[segment_index]
        if isinstance(segment, Gap):
            segments.append(segment)
            continue
        low = first[1] if segment_index == first[0] else 0
        high = last[1] if segment_index == last[0] else len(segment.coords) - 1
        if high > low:
            segments.append(Piece(segment.node_ids[low : high + 1], segment.coords[low : high + 1]))
    while segments and isinstance(segments[0], Gap):
        segments.pop(0)
    while segments and isinstance(segments[-1], Gap):
        segments.pop()
    return StitchedLine(line.strategy, segments)
