"""A long route's line in 50 km sections, each point with its distance along the route, for the app's places lookups.

A lookup near one night's stop needs only a few kilometres of the line, but reading the whole line and profile of a
4,000 km trail costs more CPU than a Worker on the free plan gets (about 8 ms just to parse the PCT's;
docs/research/d6-spike-findings.md §5.4). Rows longer than LONG_ROUTE_M also get these sections, so such a lookup
reads one or two small files. Section n covers from n * SECTION_LENGTH_M to (n + 1) * SECTION_LENGTH_M along the route,
plus the segments crossing its ends. The format is in docs/schema.md.
"""

import bisect
import math
from collections.abc import Sequence
from itertools import pairwise

from .route_rows import RouteRow

SECTION_LENGTH_M = 50_000
LONG_ROUTE_M = 200_000  # shorter rows' whole line and profile parse in well under a millisecond
EARTH_RADIUS_M = 6_371_000  # as app/lib/route-measure.ts


def along_section_key(row: RouteRow, index: int) -> str:
    return f"{row.geometry_key.rsplit('/', 1)[0]}/along/{index}.json"


def along_section_documents(row: RouteRow, geometry: dict, profile: dict) -> list[tuple[str, dict]]:
    """The row's sections by R2 key, from its stored line (geometry.geojson) and profile; none for a row up to
    LONG_ROUTE_M."""
    if row.distance_m <= LONG_ROUTE_M:
        return []
    pieces = geometry["geometry"]["coordinates"]
    along_by_piece = along_route_of_points(pieces, profile)
    section_count = math.ceil(profile["distances_m"][-1] / SECTION_LENGTH_M)
    return [
        (along_section_key(row, index), section_document(row, index, pieces, along_by_piece))
        for index in range(section_count)
    ]


def section_document(
    row: RouteRow, index: int, pieces: Sequence[Sequence[Sequence[float]]], along_by_piece: list[list[float]]
) -> dict:
    from_m, to_m = index * SECTION_LENGTH_M, (index + 1) * SECTION_LENGTH_M
    runs = []
    for points, along in zip(pieces, along_by_piece, strict=True):
        if span := segments_overlapping(along, from_m, to_m):
            first, last = span
            runs.append(
                {"points": [list(point) for point in points[first : last + 1]], "along_m": along[first : last + 1]}
            )
    return {"route_id": row.id, "from_m": from_m, "to_m": to_m, "pieces": runs}


def segments_overlapping(along: list[float], from_m: float, to_m: float) -> tuple[int, int] | None:
    """The first and last point of the segments that reach into from_m..to_m (distances never decrease), or None."""
    first = max(0, bisect.bisect_left(along, from_m) - 1)
    last = min(len(along) - 1, bisect.bisect_right(along, to_m))
    if along[last] < from_m or along[first] > to_m or first == last:
        return None
    return first, last


def along_route_of_points(pieces: Sequence[Sequence[Sequence[float]]], profile: dict) -> list[list[float]]:
    """How far along the route each point of each piece is, in metres, exactly as the app's profileDistancesOfPoints
    works it out: each piece's profile distance shared out in proportion to the haversine length along its points."""
    distances, piece_starts = profile["distances_m"], profile["piece_starts"]
    along_by_piece = []
    for piece_index, points in enumerate(pieces):
        first = 0 if piece_index == 0 else piece_starts[piece_index - 1]
        last = (piece_starts[piece_index] if piece_index < len(piece_starts) else len(distances)) - 1
        piece_start_m, piece_length_m = distances[first], distances[last] - distances[first]
        lengths = [0.0]
        for previous, point in pairwise(points):
            lengths.append(lengths[-1] + _metres_between(previous, point))
        line_length_m = lengths[-1] or 1
        along_by_piece.append([round(piece_start_m + length / line_length_m * piece_length_m) for length in lengths])
    return along_by_piece


def _metres_between(a: Sequence[float], b: Sequence[float]) -> float:
    lon1, lat1, lon2, lat2 = map(math.radians, (a[0], a[1], b[0], b[1]))
    h = math.sin((lat2 - lat1) / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin((lon2 - lon1) / 2) ** 2
    return 2 * EARTH_RADIUS_M * math.asin(math.sqrt(min(1.0, h)))
