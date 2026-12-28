"""The R2 objects for each row: a simplified route line and its elevation profile.

Formats are documented in data-spike/output/seed/README.md and docs/schema.md.
"""

import json
import math
from dataclasses import dataclass
from pathlib import Path

import shapely

from .elevation import CLIMB_THRESHOLD_M, ElevationProfile
from .geo import MetricProjection
from .route_rows import RouteRow
from .stitching import StitchedLine

GEOMETRY_TOLERANCE_M = 10.0
COORDINATE_DECIMALS = 5  # about 1 m
ELEVATION_DECIMALS = 1
DEM_NAME = "copernicus_glo30"


@dataclass(frozen=True)
class R2Object:
    key: str
    content_type: str
    body: bytes


def route_objects(row: RouteRow, line: StitchedLine, profile: ElevationProfile) -> list[R2Object]:
    return [
        R2Object(row.geometry_key, "application/geo+json", _compact_json(geometry_feature(row, line))),
        R2Object(row.profile_key, "application/json", _compact_json(profile_document(row, profile))),
    ]


def geometry_feature(row: RouteRow, line: StitchedLine) -> dict:
    """A MultiLineString of walkable pieces in walking order, simplified to 10 m. Use distance_m for the distance:
    simplifying shortens the line."""
    return {
        "type": "Feature",
        "id": row.id,
        "properties": {"name": row.name, "distance_m": row.distance_m},
        "geometry": {"type": "MultiLineString", "coordinates": [_simplified(piece.coords) for piece in line.pieces]},
    }


def profile_document(row: RouteRow, profile: ElevationProfile) -> dict:
    return {
        "route_id": row.id,
        "dem": DEM_NAME,
        "ascent_method": f"hysteresis, {CLIMB_THRESHOLD_M:g} m threshold",
        "distances_m": [round(distance) for distance in profile.distances_m],
        "elevations_m": [None if math.isnan(h) else round(h, ELEVATION_DECIMALS) for h in profile.elevations_m],
        "piece_starts": profile.piece_starts,
    }


def write_objects(objects: list[R2Object], root: Path) -> None:
    """Lay the objects out under root by their keys, so the folder mirrors the bucket."""
    for obj in objects:
        path = root / obj.key
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(obj.body)


def _simplified(coords) -> list[list[float]]:
    projection = MetricProjection.around(coords)
    line = shapely.simplify(
        shapely.LineString(projection.to_metres(coords)), GEOMETRY_TOLERANCE_M, preserve_topology=False
    )
    return [
        [round(lon, COORDINATE_DECIMALS), round(lat, COORDINATE_DECIMALS)]
        for lon, lat in projection.to_lonlat(line.coords)
    ]


def _compact_json(payload) -> bytes:
    return json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode()
