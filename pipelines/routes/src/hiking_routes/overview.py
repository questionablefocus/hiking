"""The overview the app browses from: every main route's summary and its line, as two static files in R2.

Browsing the map needs every main route at once. Reading them from D1 on each map move, and each line from R2 on
its own, costs hundreds of rows read and dozens of Worker requests a visit; two files written once per import cost
neither. Formats are documented in docs/schema.md (R2 objects).

- overview/routes-<hash>.json: a summary of each main route (kind "route"), in id order.
- overview/route-lines-<hash>.geojson: each main route's line, simplified to 50 m, with its slug and network.
- overview/current.json: the keys of the current pair (and the pair before it), written last, so the app never
  reads half an overview. Keys are named by content, so an unchanged overview writes nothing.
"""

import hashlib
import json
import math
from dataclasses import dataclass

import shapely

from .geo import MetricProjection
from .r2_objects import R2Object
from .route_rows import RouteRow

CURRENT_OVERVIEW_KEY = "overview/current.json"
LINE_TOLERANCE_M = 50.0
LINE_COORDINATE_DECIMALS = 4  # about 10 m
HASH_LENGTH = 12
SECONDS_PER_HOUR = 3600


@dataclass(frozen=True)
class Overview:
    routes: R2Object
    lines: R2Object

    def routes_summaries(self) -> list[dict]:
        return json.loads(self.routes.body)

    def current(self, previous: dict | None) -> R2Object:
        """overview/current.json naming this overview, and the one it replaces (kept for a rollback)."""
        body = {"routes": self.routes.key, "lines": self.lines.key}
        if previous and previous.get("routes") != self.routes.key:
            body["previous"] = {"routes": previous["routes"], "lines": previous["lines"]}
        return R2Object(CURRENT_OVERVIEW_KEY, "application/json", _compact_json(body))


def build_overview(rows: list[RouteRow], objects_by_key: dict[str, bytes]) -> Overview:
    """The overview of these rows' main routes, from their R2 objects (10 m lines and elevation profiles)."""
    main_routes = sorted((row for row in rows if row.kind == "route"), key=lambda row: row.id)
    summaries = [route_summary(row, json.loads(objects_by_key[row.profile_key])) for row in main_routes]
    lines = {
        "type": "FeatureCollection",
        "features": [overview_line(row, json.loads(objects_by_key[row.geometry_key])) for row in main_routes],
    }
    return Overview(
        routes=_named_by_content("overview/routes-{}.json", "application/json", _compact_json(summaries)),
        lines=_named_by_content("overview/route-lines-{}.geojson", "application/geo+json", _compact_json(lines)),
    )


def route_summary(row: RouteRow, profile: dict) -> dict:
    """What the home page lists and filters by: the same fields as the app's RouteSummary, plus network and
    countries."""
    return {
        "slug": row.slug,
        "name": row.name,
        "ref": row.ref,
        "network": row.network,
        "countries": json.loads(row.countries),
        "distanceM": row.distance_m,
        "ascentM": row.ascent_m,
        "descentM": row.descent_m,
        "roundtrip": row.roundtrip == 1,
        "bbox": [row.min_lon, row.min_lat, row.max_lon, row.max_lat],
        "walkingSeconds": round(walking_seconds(profile)),
    }


def walking_seconds(profile: dict) -> float:
    """Tobler's walking time over the profile, exactly as the app works it out (estimateWalkingSeconds in
    app/lib/walking-time.ts): each 25 m segment between samples, gaps taking no time, and a missing height
    counting as 0, as null does in JavaScript arithmetic."""
    distances = profile["distances_m"]
    heights = [0.0 if height is None else height for height in profile["elevations_m"]]
    seconds = 0.0
    for index in range(1, len(distances)):
        run_m = distances[index] - distances[index - 1]
        if run_m <= 0:
            continue
        rise_m = heights[index] - heights[index - 1]
        speed_kmh = 6 * math.exp(-3.5 * abs(rise_m / run_m + 0.05))
        seconds += run_m / 1000 / speed_kmh * SECONDS_PER_HOUR
    return seconds


def overview_line(row: RouteRow, geometry_feature: dict) -> dict:
    """A route's line for the overview map: its 10 m line simplified to 50 m."""
    pieces = geometry_feature["geometry"]["coordinates"]
    return {
        "type": "Feature",
        "properties": {"slug": row.slug, "network": row.network},
        "geometry": {"type": "MultiLineString", "coordinates": [_simplified(piece) for piece in pieces]},
    }


def _simplified(coords: list[list[float]]) -> list[list[float]]:
    projection = MetricProjection.around(coords)
    line = shapely.simplify(shapely.LineString(projection.to_metres(coords)), LINE_TOLERANCE_M, preserve_topology=False)
    return [
        [round(lon, LINE_COORDINATE_DECIMALS), round(lat, LINE_COORDINATE_DECIMALS)]
        for lon, lat in projection.to_lonlat(line.coords)
    ]


def _named_by_content(key_pattern: str, content_type: str, body: bytes) -> R2Object:
    return R2Object(key_pattern.format(hashlib.sha256(body).hexdigest()[:HASH_LENGTH]), content_type, body)


def _compact_json(payload) -> bytes:
    return json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode()
