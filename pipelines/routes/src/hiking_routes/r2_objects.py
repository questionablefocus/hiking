"""The R2 objects for each row: a simplified route line and its elevation profile, and a long row's line in sections
(along_sections.py).

Formats are documented in data-spike/output/seed/README.md and docs/schema.md.
"""

import json
import math
from dataclasses import dataclass
from pathlib import Path

import shapely

from .along_sections import along_section_documents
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


def route_objects(
    row: RouteRow, line: StitchedLine, profile: ElevationProfile, thru_hike_time_factor: float = 1.0
) -> list[R2Object]:
    geometry = geometry_feature(row, line)
    profile_json = profile_document(row, profile, thru_hike_time_factor)
    sections = along_section_documents(row, geometry, profile_json)
    return [
        R2Object(row.geometry_key, "application/geo+json", compact_json(geometry)),
        R2Object(row.profile_key, "application/json", compact_json(profile_json)),
        *(R2Object(key, "application/json", compact_json(section)) for key, section in sections),
    ]


def geometry_feature(row: RouteRow, line: StitchedLine) -> dict:
    """A MultiLineString of walkable pieces in walking order, simplified to 10 m. Use distance_m for the distance:
    simplifying shortens the line."""
    return {
        "type": "Feature",
        "id": row.id,
        "properties": {"name": row.name, "distance_m": row.distance_m},
        "geometry": {
            "type": "MultiLineString",
            "coordinates": [
                simplified_line(piece.coords, GEOMETRY_TOLERANCE_M, COORDINATE_DECIMALS) for piece in line.pieces
            ],
        },
    }


def profile_document(row: RouteRow, profile: ElevationProfile, thru_hike_time_factor: float = 1.0) -> dict:
    """The 25 m profile. A route the config says is slower than Tobler's time for a thru-hiker (the Appalachian
    Trail) also carries that factor, which the overview passes on to the app's thru-hike estimate."""
    document = {
        "route_id": row.id,
        "dem": DEM_NAME,
        "ascent_method": f"hysteresis, {CLIMB_THRESHOLD_M:g} m threshold",
        "distances_m": [round(distance) for distance in profile.distances_m],
        "elevations_m": [None if math.isnan(h) else round(h, ELEVATION_DECIMALS) for h in profile.elevations_m],
        "piece_starts": profile.piece_starts,
    }
    if thru_hike_time_factor != 1.0:
        document["thru_hike_time_factor"] = thru_hike_time_factor
    return document


def write_objects(objects: list[R2Object], root: Path) -> None:
    """Lay the objects out under root by their keys, so the folder mirrors the bucket."""
    for obj in objects:
        path = root / obj.key
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(obj.body)


def simplified_line(coords, tolerance_m: float, decimals: int) -> list[list[float]]:
    """A line simplified in metres (in its UTM zone), with coordinates rounded to `decimals` places."""
    projection = MetricProjection.around(coords)
    line = shapely.simplify(shapely.LineString(projection.to_metres(coords)), tolerance_m, preserve_topology=False)
    return [[round(lon, decimals), round(lat, decimals)] for lon, lat in projection.to_lonlat(line.coords)]


def compact_json(payload) -> bytes:
    return json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode()
