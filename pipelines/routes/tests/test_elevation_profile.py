"""Elevation profiles: heights every 25 m from a DEM, with climb counted by the 3 m rule."""

import numpy as np
import pytest
import rasterio
from rasterio.transform import from_origin

from hiking_routes.dem import DemSampler
from hiking_routes.elevation import build_profile, climb_with_threshold, fill_missing_heights

from .osm_fixtures import LAT

PIXEL_DEGREES = 0.0001  # about 7 m east-west at the fixture latitude


def write_dem(path, height_at_lon) -> DemSampler:
    """A small north-up DEM around the fixture latitude whose height depends only on longitude."""
    width, height = 200, 20
    west, north = -0.0005, LAT + height * PIXEL_DEGREES / 2
    lons = west + (np.arange(width) + 0.5) * PIXEL_DEGREES
    grid = np.tile(height_at_lon(lons), (height, 1)).astype("float32")
    profile = {
        "driver": "GTiff",
        "width": width,
        "height": height,
        "count": 1,
        "dtype": "float32",
        "crs": "EPSG:4326",
        "transform": from_origin(west, north, PIXEL_DEGREES, PIXEL_DEGREES),
        "nodata": -32767,
    }
    with rasterio.open(path, "w", **profile) as dataset:
        dataset.write(grid, 1)
    return DemSampler([path])


def test_a_steady_slope_is_sampled_every_25_m_and_climbs_by_the_height_gained(tmp_path):
    sampler = write_dem(tmp_path / "slope.tif", lambda lons: 100 + 10_000 * lons)  # 100 m up to 200 m
    piece = [(0.0, LAT), (0.01, LAT)]

    profile = build_profile([piece], sampler)

    assert profile.distances_m[:3] == pytest.approx([0, 25, 50], abs=0.5)
    assert profile.distances_m[-1] == pytest.approx(700, abs=5)
    assert profile.climb.ascent_m == pytest.approx(100, abs=4)
    assert profile.climb.descent_m == pytest.approx(0, abs=1)
    assert (profile.min_m, profile.max_m) == pytest.approx((100, 200), abs=1)


def test_climb_never_counts_the_jump_across_a_gap_between_pieces(tmp_path):
    sampler = write_dem(tmp_path / "step.tif", lambda lons: np.where(lons < 0.005, 50.0, 250.0))
    low_piece, high_piece = [(0.0, LAT), (0.004, LAT)], [(0.006, LAT), (0.01, LAT)]

    profile = build_profile([low_piece, high_piece], sampler)

    assert len(profile.piece_starts) == 1
    assert profile.climb.ascent_m == pytest.approx(0, abs=1)
    assert profile.distances_m[-1] == pytest.approx(560, abs=5)


def test_one_metre_wobbles_on_a_steady_climb_do_not_count_as_climbing():
    wobbly = np.linspace(100, 200, 401) + np.where(np.arange(401) % 2, 1.0, -1.0)

    climb = climb_with_threshold(wobbly)

    assert climb.ascent_m == pytest.approx(100, abs=5)
    assert climb.descent_m == pytest.approx(0, abs=5)


def test_a_hill_counts_its_climb_and_its_descent():
    hill = np.concatenate([np.linspace(50, 150, 50), np.linspace(150, 80, 50)])

    climb = climb_with_threshold(hill)

    assert climb.ascent_m == pytest.approx(100, abs=3)
    assert climb.descent_m == pytest.approx(70, abs=3)


def test_holes_in_the_height_data_are_filled_from_either_side():
    heights, filled = fill_missing_heights(np.array([10.0, np.nan, np.nan, 40.0]))

    assert filled == 2
    assert heights.tolist() == [10.0, 20.0, 30.0, 40.0]
