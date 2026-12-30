"""How the stitched lines of a run's rows lie against each other, in metres: for grouping routes (route_grouping.py).

Each comparison works in the metric projection of the line being compared against (the host), and every
projected line and buffer is built once.
"""

from collections.abc import Mapping
from dataclasses import dataclass
from functools import cache

import shapely

from .geo import MetricProjection
from .stitching import StitchedLine

ALONGSIDE_M = 50  # OSM sections usually share their route's ways; this allows for a path drawn twice


@dataclass(frozen=True)
class LineMatch:
    """How a candidate's line lies against a host line."""

    nearest_end_m: float  # the closer of the candidate's two ends, from the host line
    alongside_share: float  # of the candidate's length, within ALONGSIDE_M of the host line
    middle_along_m: float  # where the candidate's middle falls along the host line
    start_along_m: float  # where the candidate's start falls along the host line
    nearest_end_along_m: float  # where its closer end falls along the host line


class LineOverlap:
    def __init__(self, lines: Mapping[str, StitchedLine]):
        self.lines = lines
        self.match = cache(self._match)

    def _match(self, candidate_id: str, host_id: str) -> LineMatch | None:
        """None when either row has no line."""
        if candidate_id not in self.lines or host_id not in self.lines:
            return None
        projection = self._projection_of(host_id)
        host, candidate = self._geometry(host_id, projection), self._geometry(candidate_id, projection)
        if candidate.length == 0:
            return None
        start, end = shapely.Point(candidate.geoms[0].coords[0]), shapely.Point(candidate.geoms[-1].coords[-1])
        nearest_end = min((start, end), key=host.distance)
        return LineMatch(
            nearest_end_m=float(host.distance(nearest_end)),
            alongside_share=self.alongside_share(candidate_id, [host_id]),
            middle_along_m=float(host.project(candidate.interpolate(0.5, normalized=True))),
            start_along_m=float(host.project(start)),
            nearest_end_along_m=float(host.project(nearest_end)),
        )

    def alongside_share(self, candidate_id: str, host_ids: list[str]) -> float:
        """The share of the candidate's length within ALONGSIDE_M of any of the host lines (0 without lines)."""
        if candidate_id not in self.lines or not all(host_id in self.lines for host_id in host_ids):
            return 0.0
        projection = self._projection_of(host_ids[0])
        candidate = self._geometry(candidate_id, projection)
        if candidate.length == 0:
            return 0.0
        area = self._alongside_area(tuple(sorted(host_ids)), projection)
        return float(candidate.intersection(area).length / candidate.length)

    def in_walking_order(self, ids: list[str], host_id: str, loop_origin_id: str | None) -> list[str]:
        """The rows by where their middle falls along the host line; for a loop (give its first stage as
        loop_origin_id), counted round it from that stage's start. Rows without a line come last."""
        origin_m = None
        if loop_origin_id is not None:
            origin_match = self.match(loop_origin_id, host_id)
            origin_m = origin_match.start_along_m if origin_match else None
        length = self._geometry(host_id, self._projection_of(host_id)).length if host_id in self.lines else 0.0

        def along(row_id: str) -> tuple[float, str]:
            line_match = self.match(row_id, host_id)
            if line_match is None:
                return (float("inf"), row_id)
            if origin_m is None or length == 0:
                return (line_match.middle_along_m, row_id)
            return ((line_match.middle_along_m - origin_m) % length, row_id)

        return sorted(ids, key=along)

    def closes(self, row_id: str) -> bool:
        """True when the row's line ends where it starts."""
        if row_id not in self.lines:
            return False
        projection = self._projection_of(row_id)
        line = self._geometry(row_id, projection)
        if line.is_empty:
            return False
        start, end = shapely.Point(line.geoms[0].coords[0]), shapely.Point(line.geoms[-1].coords[-1])
        return start.distance(end) <= ALONGSIDE_M

    @cache  # noqa: B019 (one LineOverlap per run)
    def _projection_of(self, row_id: str) -> MetricProjection:
        return MetricProjection.around([coord for piece in self.lines[row_id].pieces for coord in piece.coords])

    @cache  # noqa: B019
    def _geometry(self, row_id: str, projection: MetricProjection) -> shapely.MultiLineString:
        pieces = [piece.coords for piece in self.lines[row_id].pieces if len(piece.coords) >= 2]
        return shapely.MultiLineString([projection.to_metres(coords) for coords in pieces])

    @cache  # noqa: B019
    def _alongside_area(self, host_ids: tuple[str, ...], projection: MetricProjection):
        return shapely.unary_union([self._geometry(host_id, projection) for host_id in host_ids]).buffer(ALONGSIDE_M)
