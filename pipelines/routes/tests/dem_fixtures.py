"""A tiny synthetic DEM for tests, around the OSM fixtures' line of latitude."""

from pathlib import Path

import numpy as np
import rasterio
from rasterio.transform import from_origin

from hiking_routes.dem import DemSampler

from .osm_fixtures import LAT

PIXEL_DEGREES = 0.0001  # about 7 m east-west at the fixture latitude


def write_dem(path: Path, height_at_lon) -> DemSampler:
    """A north-up DEM covering longitudes 0 to 0.015 whose height depends only on longitude."""
    width, height = 200, 40
    west, north = -0.0025, LAT + height * PIXEL_DEGREES / 2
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
