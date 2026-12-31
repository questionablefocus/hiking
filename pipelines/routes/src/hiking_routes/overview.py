"""The overview the app browses from: every main route's summary and line, and every row's walking time, as static
files in R2.

Browsing the map needs every main route at once. Reading them from D1 on each map move, and each line from R2 on
its own, costs hundreds of rows read and dozens of Worker requests a visit; files written once per import cost
neither. Walking times are worked out here once, rather than from profiles at request time. Formats are documented
in docs/schema.md ("The browsing overview").

- overview/routes-<hash>.json: a summary of each main route (kind "route") at least the shortest listed length
  (config/route-browsing.json), in slug order.
- overview/route-lines-<hash>.geojson: each of those routes' line, simplified to 50 m, with its slug and network.
- overview/walking-times-<hash>.json: every row's walking time (any kind), in id order.
- overview/current.json: the pointer to the current set of files (and the set before it, kept for a rollback),
  written last, so the app never reads half an overview. Files are named by their content, so an unchanged
  overview writes nothing.
"""

import hashlib
import json
import math
import re
from collections.abc import Iterable
from dataclasses import dataclass
from pathlib import Path

from .r2_objects import R2Object, compact_json, simplified_line
from .route_rows import RouteRow

CURRENT_OVERVIEW_KEY = "overview/current.json"
LINE_TOLERANCE_M = 50.0
LINE_COORDINATE_DECIMALS = 4  # about 10 m
HASH_LENGTH = 12
GENERATED_PART_NAME = re.compile(r"(stage|variant) \d+")
SECONDS_PER_HOUR = 3600
ROUTE_BROWSING_CONFIG = Path(__file__).resolve().parents[4] / "config" / "route-browsing.json"
SHORTEST_LISTED_MAIN_ROUTE_M = json.loads(ROUTE_BROWSING_CONFIG.read_text())["shortestListedMainRouteKm"] * 1000


def is_listed(distance_m: float) -> bool:
    """Whether a main route this long is browsed and searched: shorter ones keep their pages, reached by link."""
    return distance_m >= SHORTEST_LISTED_MAIN_ROUTE_M


@dataclass(frozen=True)
class OverviewKeys:
    """The R2 keys of one overview: its route summaries, its lines and every row's walking time (None in a pointer
    written before walking times were part of the overview)."""

    routes: str
    lines: str
    walking_times: str | None = None

    def as_set(self) -> set[str]:
        return {key for key in (self.routes, self.lines, self.walking_times) if key}

    @classmethod
    def from_json(cls, body: dict) -> "OverviewKeys":
        return cls(body["routes"], body["lines"], body.get("walkingTimes"))

    def to_json(self) -> dict:
        body = {"routes": self.routes, "lines": self.lines}
        if self.walking_times:
            body["walkingTimes"] = self.walking_times
        return body


@dataclass(frozen=True)
class OverviewPointer:
    """overview/current.json: the overview the app reads, and the one it replaced."""

    current: OverviewKeys
    previous: OverviewKeys | None = None

    @classmethod
    def from_json(cls, body: dict) -> "OverviewPointer":
        previous = body.get("previous")
        return cls(OverviewKeys.from_json(body), OverviewKeys.from_json(previous) if previous else None)

    def to_object(self) -> R2Object:
        body: dict = self.current.to_json()
        if self.previous:
            body["previous"] = self.previous.to_json()
        return R2Object(CURRENT_OVERVIEW_KEY, "application/json", compact_json(body))

    def keys(self) -> set[str]:
        return self.current.as_set() | (self.previous.as_set() if self.previous else set())


def next_pointer(existing: OverviewPointer | None, overview: OverviewKeys) -> tuple[OverviewPointer | None, set[str]]:
    """The pointer to write for a new overview (None if it's the current one already), and the keys no longer
    named by either the new current set or the set it replaces, to delete once the pointer is written."""
    if existing and existing.current == overview:
        return None, set()
    pointer = OverviewPointer(overview, existing.current if existing else None)
    retired = existing.keys() - pointer.keys() if existing else set()
    return pointer, retired


@dataclass(frozen=True)
class Overview:
    routes: R2Object
    lines: R2Object
    walking_times: R2Object
    route_count: int

    @property
    def keys(self) -> OverviewKeys:
        return OverviewKeys(self.routes.key, self.lines.key, self.walking_times.key)

    @property
    def files(self) -> tuple[R2Object, R2Object, R2Object]:
        return self.routes, self.lines, self.walking_times


@dataclass(frozen=True)
class OverviewEntries:
    """Route summaries, their lines and every row's walking time, as the overview files hold them."""

    summaries: list[dict]
    lines: list[dict]
    walking_times: list[dict]

    @classmethod
    def from_files(cls, routes_body: list[dict], lines_body: dict, walking_times_body: list[dict]) -> "OverviewEntries":
        return cls(routes_body, lines_body["features"], walking_times_body)

    def outside(self, countries: Iterable[str]) -> "OverviewEntries":
        """The routes that pass through none of these countries: another run's routes, which a run over these
        countries keeps as they are."""
        countries = set(countries)
        summaries = [summary for summary in self.summaries if not countries & set(summary["countries"])]
        slugs = {summary["slug"] for summary in summaries}
        lines = [line for line in self.lines if line["properties"]["slug"] in slugs]
        walking_times = [entry for entry in self.walking_times if not countries & set(entry["countries"])]
        return OverviewEntries(summaries, lines, walking_times)


@dataclass(frozen=True)
class WalkingTime:
    """A row's Tobler walking time, and how much longer its route takes a thru-hiker (1 for most routes)."""

    seconds: int
    thru_hike_time_factor: float = 1.0

    def overview_fields(self) -> dict:
        """walkingSeconds, plus thruHikeTimeFactor only where it isn't 1, so other routes' files don't change."""
        if self.thru_hike_time_factor == 1.0:
            return {"walkingSeconds": self.seconds}
        return {"walkingSeconds": self.seconds, "thruHikeTimeFactor": self.thru_hike_time_factor}


def build_overview(
    rows: list[RouteRow],
    objects_by_key: dict[str, bytes],
    kept: OverviewEntries | None = None,
    held_walking_times: dict[str, int | WalkingTime] | None = None,
    skip_main_ids: Iterable[str] = (),
) -> Overview:
    """The overview of these rows, from their R2 objects (10 m lines and elevation profiles), plus the kept entries of
    other countries' routes. `held_walking_times` are the current times of rows whose change waits for a later
    load, so a time always matches the profile the app has; `skip_main_ids` are waiting main routes whose existing
    summary and line feature are already carried forward in `kept`. Summaries and lines are in slug order and walking
    times in id order, so the same routes make the same files whichever run writes them."""
    kept = kept or OverviewEntries([], [], [])
    held_walking_times = held_walking_times or {}
    skipped = set(skip_main_ids)
    profiles = {row.id: json.loads(objects_by_key[row.profile_key]) for row in rows}
    times_by_id: dict[str, WalkingTime] = {}
    for row in rows:
        if row.id in held_walking_times:
            held = held_walking_times[row.id]
            times_by_id[row.id] = (
                held
                if isinstance(held, WalkingTime)
                else WalkingTime(held, profiles[row.id].get("thru_hike_time_factor", 1.0))
            )
        else:
            times_by_id[row.id] = WalkingTime(
                round(walking_seconds(profiles[row.id])),
                profiles[row.id].get("thru_hike_time_factor", 1.0),
            )
    main_routes = [row for row in rows if row.kind == "route" and row.id not in skipped and is_listed(row.distance_m)]
    parts = part_names_by_route(rows)
    kept_summaries = [summary for summary in kept.summaries if is_listed(summary["distanceM"])]
    kept_slugs = {summary["slug"] for summary in kept_summaries}
    kept_lines = [line for line in kept.lines if line["properties"]["slug"] in kept_slugs]
    summaries = kept_summaries + [route_summary(row, times_by_id[row.id], parts.get(row.id, [])) for row in main_routes]
    lines = kept_lines + [overview_line(row, json.loads(objects_by_key[row.geometry_key])) for row in main_routes]
    walking_times = kept.walking_times + [walking_time_entry(row, times_by_id[row.id]) for row in rows]
    summaries.sort(key=lambda summary: summary["slug"])
    lines.sort(key=lambda line: line["properties"]["slug"])
    walking_times.sort(key=lambda entry: entry["id"])
    collection = {"type": "FeatureCollection", "features": lines}
    return Overview(
        routes=_named_by_content("overview/routes-{}.json", "application/json", compact_json(summaries)),
        lines=_named_by_content("overview/route-lines-{}.geojson", "application/geo+json", compact_json(collection)),
        walking_times=_named_by_content(
            "overview/walking-times-{}.json", "application/json", compact_json(walking_times)
        ),
        route_count=len(summaries),
    )


def route_summary(row: RouteRow, walking_time: WalkingTime, part_names: list[str] | None = None) -> dict:
    """What the home page lists and filters by: the same fields as the app's RouteSummary, plus network,
    countries and the names of its parts, so a search for a section finds its route."""
    return {
        "slug": row.slug,
        "name": row.name,
        "localName": row.local_name,
        "ref": row.ref,
        "network": row.network,
        "countries": json.loads(row.countries),
        "distanceM": row.distance_m,
        "ascentM": row.ascent_m,
        "descentM": row.descent_m,
        "roundtrip": row.roundtrip == 1,
        "bbox": [row.min_lon, row.min_lat, row.max_lon, row.max_lat],
        **walking_time.overview_fields(),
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


def walking_time_entry(row: RouteRow, walking_time: WalkingTime) -> dict:
    """A row's walking time (any kind of row, so route pages and lists show their stages' times too), with its
    countries, so a run over some countries can keep the others'."""
    return {"id": row.id, "countries": json.loads(row.countries), **walking_time.overview_fields()}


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
