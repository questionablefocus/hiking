"""Step: elevation profiles for each stitched pilot route from both DEMs, with climb totals per smoothing method."""

import numpy as np

from .artifacts import read_stitched_pieces, write_profile, write_results
from .config import load_pilot_routes
from .elevation import DEMS, SMOOTHING_METHODS, DemSampler, ResampledLine, fill_missing_heights, resample_line
from .geo import geodesic_length_m, to_bng


def build_profiles() -> list[dict]:
    samplers = {dem.name: DemSampler(dem) for dem in DEMS}
    results = []
    for route in load_pilot_routes():
        pieces = read_stitched_pieces(route.slug)
        resampled = [resample_piece(piece) for piece in pieces]
        result = {
            "slug": route.slug,
            "name": route.name,
            "samples": sum(len(r.distances_m) for r in resampled),
            "dems": {},
        }
        for dem_name, sampler in samplers.items():
            piece_heights, filled = sample_pieces(sampler, resampled)
            if filled:
                print(f"  WARNING: {filled} {dem_name} samples on {route.name} had no height and were interpolated")
            result["dems"][dem_name] = {
                "filled_samples": filled,
                "methods": {method.name: totals_over_pieces(method, piece_heights) for method in SMOOTHING_METHODS},
            }
            write_profile(route.slug, dem_name, join_profile(resampled, piece_heights))
        results.append(result)
        print(f"{route.name}: {result['samples']} samples")
    write_results("elevation", results)
    return results


def resample_piece(piece_coords) -> ResampledLine:
    """Resample in British National Grid metres, then rescale distances so they add up to the geodesic length."""
    resampled = resample_line(to_bng(piece_coords))
    projected_length = resampled.distances_m[-1]
    if projected_length > 0:
        resampled.distances_m = resampled.distances_m * (geodesic_length_m(piece_coords) / projected_length)
    return resampled


def sample_pieces(sampler: DemSampler, resampled: list[ResampledLine]) -> tuple[list[np.ndarray], int]:
    piece_heights, filled_total = [], 0
    for line in resampled:
        heights, filled = fill_missing_heights(sampler.sample(line.eastings, line.northings))
        piece_heights.append(heights)
        filled_total += filled
    return piece_heights, filled_total


def totals_over_pieces(method, piece_heights: list[np.ndarray]) -> dict:
    """Climb is summed piece by piece, so the jump across a gap never counts as ascent."""
    totals = [method.totals(heights) for heights in piece_heights if len(heights) > 1]
    return {
        "ascent_m": round(sum(t.ascent_m for t in totals)),
        "descent_m": round(sum(t.descent_m for t in totals)),
        "min_m": round(min(t.min_m for t in totals), 1),
        "max_m": round(max(t.max_m for t in totals), 1),
    }


def join_profile(resampled: list[ResampledLine], piece_heights: list[np.ndarray]) -> dict:
    """One profile for the whole route: distances run on across pieces, gaps are not counted."""
    distances, heights, piece_starts, offset = [], [], [], 0.0
    for line, piece in zip(resampled, piece_heights, strict=True):
        if distances:
            piece_starts.append(len(distances))
        distances.extend((line.distances_m + offset).tolist())
        heights.extend(piece.tolist())
        offset += line.distances_m[-1]
    return {"distances_m": distances, "elevations_m": heights, "piece_starts": piece_starts}
