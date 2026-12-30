"""The overview the app browses from: every main route's summary and its line, as two static files in R2.

Browsing the map needs every main route at once. Reading them from D1 on each map move, and each line from R2 on
its own, costs hundreds of rows read and dozens of Worker requests a visit; two files written once per import cost
neither. Formats are documented in docs/schema.md ("The browsing overview").

- overview/routes-<hash>.json: a summary of each main route (kind "route"), in id order.
- overview/route-lines-<hash>.geojson: each main route's line, simplified to 50 m, with its slug and network.
- overview/current.json: the pointer to the current pair (and the pair before it, kept for a rollback), written
  last, so the app never reads half an overview. Files are named by their content, so an unchanged overview
  writes nothing.
"""

import hashlib
import json
import math
import re
from collections.abc import Iterable
from dataclasses import dataclass

from .r2_objects import R2Object, compact_json, simplified_line
from .route_rows import RouteRow

CURRENT_OVERVIEW_KEY = "overview/current.json"
LINE_TOLERANCE_M = 50.0
LINE_COORDINATE_DECIMALS = 4  # about 10 m
HASH_LENGTH = 12
GENERATED_PART_NAME = re.compile(r"(stage|variant) \d+")
SECONDS_PER_HOUR = 3600


@dataclass(frozen=True)
class OverviewKeys:
    """The R2 keys of one overview: its route summaries and its lines."""

    routes: str
    lines: str

    def as_set(self) -> set[str]:
        return {self.routes, self.lines}


@dataclass(frozen=True)
class OverviewPointer:
    """overview/current.json: the overview the app reads, and the one it replaced."""

    current: OverviewKeys
    previous: OverviewKeys | None = None

    @classmethod
    def from_json(cls, body: dict) -> "OverviewPointer":
        previous = body.get("previous")
        return cls(OverviewKeys(body["routes"], body["lines"]), OverviewKeys(**previous) if previous else None)

    def to_object(self) -> R2Object:
        body: dict = {"routes": self.current.routes, "lines": self.current.lines}
        if self.previous:
            body["previous"] = {"routes": self.previous.routes, "lines": self.previous.lines}
        return R2Object(CURRENT_OVERVIEW_KEY, "application/json", compact_json(body))

    def keys(self) -> set[str]:
        return self.current.as_set() | (self.previous.as_set() if self.previous else set())


def next_pointer(existing: OverviewPointer | None, overview: OverviewKeys) -> tuple[OverviewPointer | None, set[str]]:
    """The pointer to write for a new overview (None if it's the current one already), and the keys no longer
    named by either the new current pair or the pair it replaces, to delete once the pointer is written."""
    if existing and existing.current == overview:
        return None, set()
    pointer = OverviewPointer(overview, existing.current if existing else None)
    retired = existing.keys() - pointer.keys() if existing else set()
    return pointer, retired


@dataclass(frozen=True)
class Overview:
    routes: R2Object
    lines: R2Object
    route_count: int

    @property
    def keys(self) -> OverviewKeys:
        return OverviewKeys(self.routes.key, self.lines.key)


@dataclass(frozen=True)
class OverviewEntries:
    """Route summaries and their lines, as the overview files hold them."""

    summaries: list[dict]
    lines: list[dict]

    @classmethod
    def from_files(cls, routes_body: list[dict], lines_body: dict) -> "OverviewEntries":
        return cls(routes_body, lines_body["features"])

    def outside(self, countries: Iterable[str]) -> "OverviewEntries":
        """The routes that pass through none of these countries: another run's routes, which a run over these
        countries keeps as they are."""
        countries = set(countries)
        summaries = [summary for summary in self.summaries if not countries & set(summary["countries"])]
        slugs = {summary["slug"] for summary in summaries}
        return OverviewEntries(summaries, [line for line in self.lines if line["properties"]["slug"] in slugs])


def build_overview(
    rows: list[RouteRow], objects_by_key: dict[str, bytes], kept: OverviewEntries | None = None
) -> Overview:
    """The overview of these rows' main routes, from their R2 objects (10 m lines and elevation profiles), plus the
    kept entries of other countries' routes. Entries are in slug order, so the same routes make the same files
    whichever run writes them."""
    main_routes = [row for row in rows if row.kind == "route"]
    kept = kept or OverviewEntries([], [])
    parts = part_names_by_route(rows)
    summaries = kept.summaries + [
        route_summary(row, json.loads(objects_by_key[row.profile_key]), parts.get(row.id, [])) for row in main_routes
    ]
    lines = kept.lines + [overview_line(row, json.loads(objects_by_key[row.geometry_key])) for row in main_routes]
    summaries.sort(key=lambda summary: summary["slug"])
    lines.sort(key=lambda line: line["properties"]["slug"])
    collection = {"type": "FeatureCollection", "features": lines}
    return Overview(
        routes=_named_by_content("overview/routes-{}.json", "application/json", compact_json(summaries)),
        lines=_named_by_content("overview/route-lines-{}.geojson", "application/geo+json", compact_json(collection)),
        route_count=len(summaries),
    )


def route_summary(row: RouteRow, profile: dict, part_names: list[str] | None = None) -> dict:
    """What the home page lists and filters by: the same fields as the app's RouteSummary, plus network,
    countries and the names of its parts, so a search for a section finds its route."""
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
        "partNames": part_names or [],
    }


def part_names_by_route(rows: list[RouteRow]) -> dict[str, list[str]]:
    """For name search: the names of each main route's stages, sections and variants, stages first in walking
    order, without the main route's name in front ("Section 03", "Hastings Link"). Names the import made up for
    unnamed rows ("variant 17910237") are left out."""
    by_id = {row.id: row for row in rows}
    parts: dict[str, list[str]] = {}
    for row in sorted(
        (row for row in rows if row.kind != "route"), key=lambda row: (row.kind != "stage", row.position or 0, row.id)
    ):
        main = row
        while main.parent_id in by_id:
            main = by_id[main.parent_id]
        name = part_name(row.name, main.name)
        names = parts.setdefault(main.id, [])
        if not GENERATED_PART_NAME.fullmatch(name) and name not in names:
            names.append(name)
    return parts


def part_name(name: str, main_name: str) -> str:
    """A part's name without its main route's name in front: "Capital Ring (Section 03)" → "Section 03"."""
    if not name.casefold().startswith(main_name.casefold()):
        return name
    rest = name[len(main_name) :].strip()
    if rest.startswith("(") and rest.endswith(")") and rest.count("(") == 1:
        rest = rest[1:-1]
    return rest.lstrip("-\u2013\u2014:,/ ").strip() or name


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
        "geometry": {
            "type": "MultiLineString",
            "coordinates": [simplified_line(piece, LINE_TOLERANCE_M, LINE_COORDINATE_DECIMALS) for piece in pieces],
        },
    }


def _named_by_content(key_pattern: str, content_type: str, body: bytes) -> R2Object:
    return R2Object(key_pattern.format(hashlib.sha256(body).hexdigest()[:HASH_LENGTH]), content_type, body)
