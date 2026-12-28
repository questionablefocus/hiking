from collections.abc import Sequence

import numpy as np
from pyproj import Geod, Transformer

from .osm_model import LonLat

WGS84_GEOD = Geod(ellps="WGS84")

# British National Grid: metres, good for distances and buffers anywhere in Great Britain.
# A global pipeline would pick a local projection (e.g. UTM zone) or work geodesically.
BRITISH_NATIONAL_GRID = "EPSG:27700"
LONLAT_TO_BNG = Transformer.from_crs("EPSG:4326", BRITISH_NATIONAL_GRID, always_xy=True)
BNG_TO_LONLAT = Transformer.from_crs(BRITISH_NATIONAL_GRID, "EPSG:4326", always_xy=True)


def geodesic_length_m(coords: Sequence[LonLat]) -> float:
    if len(coords) < 2:
        return 0.0
    lons, lats = zip(*coords, strict=True)
    return WGS84_GEOD.line_length(lons, lats)


def geodesic_distance_m(a: LonLat, b: LonLat) -> float:
    _, _, distance = WGS84_GEOD.inv(a[0], a[1], b[0], b[1])
    return distance


def to_bng(coords: Sequence[LonLat]) -> list[tuple[float, float]]:
    lons, lats = zip(*coords, strict=True)
    xs, ys = LONLAT_TO_BNG.transform(lons, lats)
    return list(zip(xs, ys, strict=True))


def to_lonlat(coords: Sequence[tuple[float, float]]) -> list[LonLat]:
    xs, ys = zip(*coords, strict=True)
    lons, lats = BNG_TO_LONLAT.transform(xs, ys)
    return list(zip(lons, lats, strict=True))


EARTH_RADIUS_M = 6_371_008.8


def haversine_m(origin: LonLat, points: np.ndarray) -> np.ndarray:
    """Great-circle distance from one lon/lat to an array of lon/lat points (last axis is lon, lat)."""
    lon1, lat1 = np.radians(origin)
    lon2, lat2 = np.radians(points[..., 0]), np.radians(points[..., 1])
    a = np.sin((lat2 - lat1) / 2) ** 2 + np.cos(lat1) * np.cos(lat2) * np.sin((lon2 - lon1) / 2) ** 2
    return 2 * EARTH_RADIUS_M * np.arcsin(np.sqrt(a))
