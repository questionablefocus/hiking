"""Elevation profiles: heights every 25 m from a DEM, with climb counted by the 3 m rule."""

import json
import math

import numpy as np
import pytest
import rasterio
from rasterio.transform import from_origin

from hiking_routes.dem import DemSampler
from hiking_routes.elevation import build_profile

from .dem_fixtures import write_dem
from .osm_fixtures import LAT, OsmFixture, configured_route
from .run_fixtures import build_test_run


def test_a_steady_slope_is_sampled_every_25_m_and_climbs_by_the_height_gained(tmp_path):
    with write_dem(tmp_path / "slope.tif", lambda lons: 100 + 10_000 * lons) as sampler:  # 100 m up to 200 m
        piece = [(0.0, LAT), (0.01, LAT)]
        profile = build_profile([piece], sampler)

    assert profile.distances_m[:3] == pytest.approx([0, 25, 50], abs=0.5)
    assert profile.distances_m[-1] == pytest.approx(700, abs=5)
    assert profile.climb.ascent_m == pytest.approx(100, abs=4)
    assert profile.climb.descent_m == pytest.approx(0, abs=1)
    assert (profile.min_m, profile.max_m) == pytest.approx((100, 200), abs=1)


def test_climb_never_counts_the_jump_across_a_gap_between_pieces(tmp_path):
    with write_dem(tmp_path / "step.tif", lambda lons: np.where(lons < 0.005, 50.0, 250.0)) as sampler:
        low_piece, high_piece = [(0.0, LAT), (0.004, LAT)], [(0.006, LAT), (0.01, LAT)]
        profile = build_profile([low_piece, high_piece], sampler)

    assert len(profile.piece_starts) == 1
    assert profile.climb.ascent_m == pytest.approx(0, abs=1)
    assert profile.distances_m[-1] == pytest.approx(560, abs=5)


def test_one_metre_wobbles_on_a_steady_climb_do_not_count_as_climbing(tmp_path):
    # A 100 m climb with +/- 1 m sinusoidal DEM ripples well under the 3 m hysteresis threshold.
    def wobbly_slope(lons):
        return 100 + 10_000 * lons + np.sin(lons * 20_000)

    with write_dem(tmp_path / "wobbly.tif", wobbly_slope) as sampler:
        profile = build_profile([[(0.0, LAT), (0.01, LAT)]], sampler)

    assert profile.climb.ascent_m == pytest.approx(100, abs=5)
    assert profile.climb.descent_m == pytest.approx(0, abs=5)


def test_a_hill_counts_its_climb_and_its_descent(tmp_path):
    # Rises from 50 m at lon 0.0 to 150 m at lon 0.005, then drops to 80 m at lon 0.010.
    def hill(lons):
        return np.where(lons <= 0.005, 50 + 20_000 * lons, 150 - 14_000 * (lons - 0.005))

    with write_dem(tmp_path / "hill.tif", hill) as sampler:
        profile = build_profile([[(0.0, LAT), (0.01, LAT)]], sampler)

    assert profile.climb.ascent_m == pytest.approx(100, abs=4)
    assert profile.climb.descent_m == pytest.approx(70, abs=4)


def test_holes_in_the_height_data_are_filled_from_either_side(tmp_path):
    # A nodata strip in the middle of the slope is interpolated linearly between its valid neighbours.
    def with_hole(lons):
        heights = 100 + 10_000 * lons
        return np.where((lons > 0.004) & (lons < 0.006), -32767.0, heights)

    with write_dem(tmp_path / "hole.tif", with_hole) as sampler:
        profile = build_profile([[(0.0, LAT), (0.01, LAT)]], sampler)

    assert profile.filled_samples > 0
    assert not any(math.isnan(height) for height in profile.elevations_m)
    assert profile.climb.ascent_m == pytest.approx(100, abs=4)


def _write_tile(
    path, *, west: float, north: float, pixel_x: float, pixel_y: float, width: int, height: int, value: float
):
    grid = np.full((height, width), value, dtype="float32")
    profile = {
        "driver": "GTiff",
        "width": width,
        "height": height,
        "count": 1,
        "dtype": "float32",
        "crs": "EPSG:4326",
        "transform": from_origin(west, north, pixel_x, pixel_y),
        "nodata": -32767,
    }
    with rasterio.open(path, "w", **profile) as dataset:
        dataset.write(grid, 1)


def test_multi_resolution_mosaic_seam_falls_back_to_nearest_valid_corner_without_nan(tmp_path):
    # Two mosaics with different longitude pixel widths meet along latitude 50.0 (as Copernicus 1" and 1.5" do).
    south = tmp_path / "south.tif"
    north = tmp_path / "north.tif"
    _write_tile(south, west=-0.01, north=50.0, pixel_x=0.0002, pixel_y=0.0002, width=100, height=60, value=120.0)
    _write_tile(north, west=-0.01, north=50.012, pixel_x=0.0003, pixel_y=0.0002, width=80, height=60, value=120.0)

    with DemSampler([south, north]) as sampler:
        # Cross straight over the 50.0 seam; every sample (including points on the seam) must have a valid height.
        profile = build_profile([[(0.0, 49.995), (0.0, 50.005)]], sampler)
        datasets = [mosaic.dataset for mosaic in sampler.mosaics]

    assert all(dataset.closed for dataset in datasets)
    assert profile.filled_samples == 0
    assert not any(math.isnan(height) for height in profile.elevations_m)
    assert profile.min_m == pytest.approx(120.0, abs=0.5)
    assert profile.max_m == pytest.approx(120.0, abs=0.5)


def test_a_route_over_an_all_nodata_area_stores_null_elevations_and_no_climb(tmp_path):
    osm = OsmFixture()
    osm.path_along(10, 100, [0.000, 0.010])
    osm.relation(1, [("w", 10, "")], type="route", route="hiking", network="nwn", name="Sea Walk")

    with write_dem(tmp_path / "nodata.tif", lambda lons: np.full_like(lons, -32767.0)) as sampler:
        output, files = build_test_run(osm, tmp_path, sampler, routes=[configured_route()])

    row = output.rows[0]
    assert (row.ascent_m, row.descent_m, row.min_ele_m, row.max_ele_m) == (None, None, None, None)
    profile_doc = json.loads((files.objects_root / row.profile_key).read_text())
    assert all(height is None for height in profile_doc["elevations_m"])
