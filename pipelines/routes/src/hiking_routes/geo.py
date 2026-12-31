"""Distances on the ellipsoid, and a metric projection for working in metres anywhere in the world."""

from collections.abc import Sequence
from dataclasses import dataclass
from functools import cache

import numpy as np
from pyproj import Geod, Transformer

from .osm_model import LonLat

WGS84_GEOD = Geod(ellps="WGS84")
EARTH_RADIUS_M = 6_371_008.8


def geodesic_length_m(coords: Sequence[LonLat]) -> float:
    if len(coords) < 2:
        return 0.0
    lons, lats = zip(*coords, strict=True)
    return WGS84_GEOD.line_length(lons, lats)


def geodesic_distance_m(a: LonLat, b: LonLat) -> float:
    _, _, distance = WGS84_GEOD.inv(a[0], a[1], b[0], b[1])
    return distance


def haversine_m(origin: LonLat, points: np.ndarray) -> np.ndarray:
    """Great-circle distance from one lon/lat to an array of lon/lat points (last axis is lon, lat)."""
    lon1, lat1 = np.radians(origin)
    lon2, lat2 = np.radians(points[..., 0]), np.radians(points[..., 1])
    a = np.sin((lat2 - lat1) / 2) ** 2 + np.cos(lat1) * np.cos(lat2) * np.sin((lon2 - lon1) / 2) ** 2
    return 2 * EARTH_RADIUS_M * np.arcsin(np.sqrt(np.minimum(a, 1.0)))


@dataclass(frozen=True)
class MetricProjection:
    """The UTM zone around a line, for simplifying and resampling in metres.

    Lengths measured here are close to, but not exactly, geodesic, so distances that get stored are always
    measured (or rescaled) geodesically.
    """

    epsg: int

    @classmethod
    def around(cls, coords: Sequence[LonLat]) -> "MetricProjection":
        lons, lats = zip(*coords, strict=True)
        centre_lon, centre_lat = (min(lons) + max(lons)) / 2, (min(lats) + max(lats)) / 2
        zone = min(int((centre_lon + 180) // 6) + 1, 60)
        return cls(epsg=(32600 if centre_lat >= 0 else 32700) + zone)

    def to_metres(self, coords: Sequence[LonLat]) -> list[tuple[float, float]]:
        xs, ys = _transformers(self.epsg)[0].transform(*zip(*coords, strict=True))
        return list(zip(xs, ys, strict=True))

    def to_lonlat(self, coords: Sequence[tuple[float, float]]) -> list[LonLat]:
        lons, lats = _transformers(self.epsg)[1].transform(*zip(*coords, strict=True))
        return list(zip(lons, lats, strict=True))


@cache
def _transformers(epsg: int) -> tuple[Transformer, Transformer]:
    return (
        Transformer.from_crs("EPSG:4326", f"EPSG:{epsg}", always_xy=True),
        Transformer.from_crs(f"EPSG:{epsg}", "EPSG:4326", always_xy=True),
    )
