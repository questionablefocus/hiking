"""Elevation profiles: heights every 25 m along a route's pieces, and climb totals with the 3 m rule.

The profile is stored unsmoothed. Climb counts a rise or fall only once the height has moved CLIMB_THRESHOLD_M
from the last high or low point, which absorbs DEM noise (docs/research/phase-0-spike-findings.md §3). The app applies
the same rule to stretches of the stored profile, so stage totals add up to the route's.
"""

from collections.abc import Sequence
from dataclasses import dataclass
from itertools import pairwise

import numpy as np
import shapely

from .dem import DemSampler
from .geo import MetricProjection, geodesic_length_m
from .osm_model import LonLat

SAMPLE_SPACING_M = 25.0
CLIMB_THRESHOLD_M = 3.0


@dataclass(frozen=True)
class Climb:
    ascent_m: float
    descent_m: float


@dataclass
class ElevationProfile:
    """One profile for a whole route. Distances run on across pieces without counting the gaps between them."""

    distances_m: list[float]
    elevations_m: list[float]
    piece_starts: list[int]  # indexes where a new piece starts; climb never counts across these
    filled_samples: int  # samples with no DEM height, interpolated from their neighbours

    @property
    def climb(self) -> Climb:
        totals = [climb_with_threshold(piece) for piece in self._pieces()]
        return Climb(sum(t.ascent_m for t in totals), sum(t.descent_m for t in totals))

    @property
    def min_m(self) -> float:
        return min(self.elevations_m)

    @property
    def max_m(self) -> float:
        return max(self.elevations_m)

    def _pieces(self) -> list[np.ndarray]:
        bounds = [0, *self.piece_starts, len(self.elevations_m)]
        return [np.asarray(self.elevations_m[start:end]) for start, end in pairwise(bounds)]


def build_profile(pieces: Sequence[Sequence[LonLat]], sampler: DemSampler) -> ElevationProfile:
    distances: list[float] = []
    elevations: list[float] = []
    piece_starts: list[int] = []
    filled_total = 0
    for coords in pieces:
        piece_distances, lons, lats = resample_piece(coords)
        heights, filled = fill_missing_heights(sampler.sample(lons, lats))
        if distances:
            piece_starts.append(len(distances))
        offset = distances[-1] if distances else 0.0
        distances.extend((piece_distances + offset).tolist())
        elevations.extend(heights.tolist())
        filled_total += filled
    return ElevationProfile(distances, elevations, piece_starts, filled_total)


def resample_piece(coords: Sequence[LonLat]) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Points every 25 m (and at the very end), with distances rescaled to add up to the geodesic length."""
    projection = MetricProjection.around(coords)
    line = shapely.LineString(projection.to_metres(coords))
    distances = np.append(np.arange(0.0, line.length, SAMPLE_SPACING_M), line.length)
    points = shapely.get_coordinates(shapely.line_interpolate_point(line, distances))
    lons, lats = np.asarray(projection.to_lonlat(points)).T
    if line.length > 0:
        distances = distances * (geodesic_length_m(coords) / line.length)
    return distances, lons, lats


def fill_missing_heights(heights: np.ndarray) -> tuple[np.ndarray, int]:
    """Linearly interpolate along the profile over DEM holes (never from OSM ele tags). Returns the count filled."""
    missing = np.isnan(heights)
    if not missing.any() or missing.all():
        return heights, int(missing.sum())
    indexes = np.arange(len(heights))
    filled = heights.copy()
    filled[missing] = np.interp(indexes[missing], indexes[~missing], heights[~missing])
    return filled, int(missing.sum())


def climb_with_threshold(heights: Sequence[float], threshold_m: float = CLIMB_THRESHOLD_M) -> Climb:
    """Ascent and descent counting only rises and falls of at least threshold_m from the last turning point."""
    ascent = descent = 0.0
    if len(heights) == 0:
        return Climb(ascent, descent)
    reference = heights[0]
    for height in heights[1:]:
        change = height - reference
        if change >= threshold_m:
            ascent += change
            reference = height
        elif change <= -threshold_m:
            descent -= change
            reference = height
    return Climb(ascent, descent)
