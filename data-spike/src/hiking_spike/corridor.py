"""Where points sit relative to a route: distance off it, and distance along it from the start."""

from typing import NamedTuple

import numpy as np
import shapely
import shapely.ops

from .geo import LONLAT_TO_BNG, geodesic_length_m, to_bng
from .osm_model import LonLat

CHUNK_M = 500.0


class _Chunk(NamedTuple):
    line: shapely.LineString  # British National Grid metres
    start_m: float  # geodesic distance along the route where this chunk starts
    scale: float  # geodesic metres per projected metre on this chunk's piece


class RouteCorridor:
    """The route's pieces cut into short chunks in a spatial index, walked in order from the start.

    Distances along the route skip the gaps between pieces, matching the elevation profile.
    """

    def __init__(self, pieces: list[list[LonLat]]):
        self.chunks: list[_Chunk] = []
        walked_m = 0.0
        for piece in pieces:
            projected = shapely.LineString(to_bng(piece))
            scale = geodesic_length_m(piece) / projected.length if projected.length else 1.0
            for start in np.arange(0.0, projected.length, CHUNK_M):
                chunk = shapely.ops.substring(projected, start, min(start + CHUNK_M, projected.length))
                if chunk.geom_type == "LineString" and chunk.length > 0:
                    self.chunks.append(_Chunk(chunk, walked_m + start * scale, scale))
            walked_m += projected.length * scale
        self.tree = shapely.STRtree([chunk.line for chunk in self.chunks])

    def locate(self, lons, lats, max_distance_m: float) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
        """For points within max_distance_m: (their indexes, metres off the route, metres along it)."""
        xs, ys = LONLAT_TO_BNG.transform(np.asarray(lons), np.asarray(lats))
        points = shapely.points(xs, ys)
        (point_indexes, chunk_indexes), off_route = self.tree.query_nearest(
            points, max_distance=max_distance_m, return_distance=True, all_matches=False
        )
        along = np.array(
            [
                self.chunks[chunk].start_m + self.chunks[chunk].line.project(points[point]) * self.chunks[chunk].scale
                for point, chunk in zip(point_indexes, chunk_indexes, strict=True)
            ]
        )
        return point_indexes, off_route, along
