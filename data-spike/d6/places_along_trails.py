"""Places along the US long trails: how they're tagged, how many lie within a corridor of each trail, and what a
corridor-scoped load would cost in D1 rows and megabytes, against loading whole states.

uv run --project pipelines/places --with pyproj python -I data-spike/d6/places_along_trails.py \
    <lines.geojson> <out-dir> <state-extract.osm.pbf>...

lines.geojson comes from trails_report.py. Each state extract is cut down to candidate places
first (the production osmium filter plus the US-only tags below), cached in ~/.cache/hiking-data/work/d6.

Places get the production category (hiking_places.categories) when they have one. Objects the production rules
don't cover but a US thru-hiker would want are counted under extra categories, so we can see whether they're worth
adding: other shelters (AT lean-tos are `shelter_type=lean_to`), water taps and water points, post offices
(resupply mail drops) and other shops.
"""

import json
import math
import sqlite3
import subprocess
import sys
import tempfile
import time
from collections import Counter
from dataclasses import dataclass
from pathlib import Path

import numpy as np
import osmium
import shapely
from hiking_places.categories import categorise, osmium_filter_expressions
from hiking_places.d1 import REPO_ROOT
from hiking_places.osm_reader import _area_geometry
from hiking_places.place import place_from_osm
from hiking_places.sql import PLACE_COLUMNS, stored_values
from pyproj import Transformer

WORK_DIR = Path.home() / ".cache" / "hiking-data" / "work" / "d6"
MIGRATIONS = REPO_ROOT / "migrations" / "places-gb"
RADII_KM = (1, 2, 5, 10, 20)
STAY = ("campsite", "bothy", "hut", "hostel", "guesthouse", "hotel")
STAY_AND_WATER = (*STAY, "water")
ROWS_WRITTEN_PER_INSERT = 3  # the row, its primary key and its (category, lat, lon) index entry
DAILY_PLACES_BUDGET = 40_000
# CONUS Albers (equal area). Distances are off by at most ~1-2% across the lower 48, enough for counting.
TO_METRES = Transformer.from_crs("EPSG:4326", "EPSG:5070", always_xy=True)

EXTRA_FILTERS = (
    "nwr/amenity=shelter",
    "nwr/man_made=water_tap",
    "nwr/amenity=water_point",
    "nwr/amenity=post_office",
    "nwr/shop=general",
    "nwr/shop=outdoor",
    "nwr/shop=sports",
    "n/place=town,village,hamlet,city",
)


EXTRA_CATEGORIES = ("shelter_other", "water_other", "post_office", "shop_other", "settlement")


def extra_category(tags) -> str | None:
    """US thru-hiking places the production categories don't cover."""
    if tags.get("amenity") == "shelter":
        return "shelter_other"  # basic_hut is already a bothy
    if tags.get("man_made") == "water_tap" or tags.get("amenity") == "water_point":
        return "water_other"
    if tags.get("amenity") == "post_office":
        return "post_office"
    if tags.get("shop") in ("general", "outdoor", "sports"):
        return "shop_other"
    if tags.get("place") in ("town", "village", "hamlet", "city"):
        return "settlement"
    return None


@dataclass
class TaggedPlace:
    osm_type: str
    osm_id: int
    category: str
    lon: float
    lat: float
    tags: dict[str, str]
    state: str

    @property
    def ref(self) -> str:
        return f"{self.osm_type}/{self.osm_id}"


class _TaggedPlacesHandler(osmium.SimpleHandler):
    def __init__(self, state: str):
        super().__init__()
        self.state = state
        self.places: list[TaggedPlace] = []

    def _add(self, osm_type, osm_id, tags, lon, lat):
        category = categorise(tags) or extra_category(tags)
        if category:
            self.places.append(TaggedPlace(osm_type, osm_id, category, float(lon), float(lat), dict(tags), self.state))

    def node(self, node):
        if node.tags:
            self._add("node", node.id, node.tags, node.location.lon, node.location.lat)

    def way(self, way):
        if way.is_closed() or not (categorise(way.tags) or extra_category(way.tags)):
            return
        located = [(n.lon, n.lat) for n in way.nodes if n.location.valid()]
        if located:
            lon, lat = np.mean(located, axis=0)
            self._add("way", way.id, way.tags, lon, lat)

    def area(self, area):
        if not (categorise(area.tags) or extra_category(area.tags)):
            return
        geometry = _area_geometry(area)
        if geometry is not None:
            centroid = geometry.centroid
            self._add("way" if area.from_way() else "relation", area.orig_id(), area.tags, centroid.x, centroid.y)


def read_state(extract: Path) -> tuple[list[TaggedPlace], dict]:
    state = extract.name.removesuffix("-latest.osm.pbf")
    filtered = WORK_DIR / f"places-{state}.osm.pbf"
    summary = {"state": state, "extract_mb": round(extract.stat().st_size / 1e6)}
    if not filtered.exists():
        WORK_DIR.mkdir(parents=True, exist_ok=True)
        started = time.monotonic()
        command = ["osmium", "tags-filter", str(extract), *osmium_filter_expressions(), *EXTRA_FILTERS]
        subprocess.run([*command, "--overwrite", "-o", str(filtered)], check=True)
        summary["filter_seconds"] = round(time.monotonic() - started, 1)
    handler = _TaggedPlacesHandler(state)
    handler.apply_file(str(filtered), locations=True)
    summary["filtered_mb"] = round(filtered.stat().st_size / 1e6, 1)
    return handler.places, summary


def corridors(trail: dict, radii_km=RADII_KM) -> dict[int, shapely.Geometry]:
    lines = []
    for coords in trail["geometry"]["coordinates"]:
        xs, ys = TO_METRES.transform(*zip(*coords, strict=True))
        lines.append(shapely.LineString(list(zip(xs, ys, strict=True))).simplify(50))
    multiline = shapely.MultiLineString(lines)
    result = {}
    for radius in radii_km:
        corridor = multiline.buffer(radius * 1000, quad_segs=4)
        shapely.prepare(corridor)
        result[radius] = corridor
    return result


def database_size_mb(places: list[TaggedPlace]) -> float:
    """The places as the production importer would store them, in SQLite with the real schema, after VACUUM."""
    with tempfile.TemporaryDirectory() as directory:
        path = Path(directory) / "places.sqlite"
        connection = sqlite3.connect(path)
        for migration in sorted(MIGRATIONS.glob("*.sql")):
            connection.executescript(migration.read_text())
        rows = []
        for p in places:
            place = place_from_osm(p.osm_type, p.osm_id, p.category, p.tags, p.lon, p.lat, None, "us")
            values = {**stored_values(place), "imported_at": "2026-12-30T00:00:00Z"}
            rows.append(tuple(values[column] for column in PLACE_COLUMNS))
        placeholders = ", ".join("?" for _ in PLACE_COLUMNS)
        connection.executemany(f"INSERT INTO places ({', '.join(PLACE_COLUMNS)}) VALUES ({placeholders})", rows)
        connection.commit()
        connection.execute("VACUUM")
        connection.close()
        return round(path.stat().st_size / 1e6, 2)


def load_cost(places: list[TaggedPlace]) -> dict:
    rows_written = len(places) * ROWS_WRITTEN_PER_INSERT
    return {
        "rows": len(places),
        "size_mb": database_size_mb(places),
        "first_load_rows_written": rows_written,
        "days_at_40k": math.ceil(rows_written / DAILY_PLACES_BUDGET),
    }


def tag_values(places: list[TaggedPlace], keys: tuple[str, ...]) -> dict:
    return {key: dict(Counter(p.tags[key] for p in places if key in p.tags).most_common(10)) for key in keys}


def tagging_detail(near: list[TaggedPlace]) -> dict:
    """How the places a thru-hiker sleeps at and drinks from are tagged, within the trail's 2 km corridor."""
    campsites = [p for p in near if p.category == "campsite"]
    shelters = [p for p in near if p.tags.get("amenity") == "shelter"]
    water = [p for p in near if p.category in ("water", "water_other")]
    return {
        "campsites": len(campsites),
        "campsites_backcountry_yes": sum(p.tags.get("backcountry") == "yes" for p in campsites),
        "campsite_values": tag_values(
            campsites, ("backcountry", "camp_site", "tents", "fee", "reservation", "access", "operator", "toilets")
        ),
        "campsites_named": sum(bool(p.tags.get("name")) for p in campsites),
        "shelters": len(shelters),
        "shelter_values": tag_values(shelters, ("shelter_type", "operator", "capacity", "fee", "access", "building")),
        "shelters_named": sum(bool(p.tags.get("name")) for p in shelters),
        "shelters_named_shelter_or_lean_to": sum(
            any(word in p.tags.get("name", "").lower() for word in ("shelter", "lean-to", "lean to", "leanto"))
            for p in shelters
        ),
        "water": len(water),
        "water_values": tag_values(
            water, ("amenity", "natural", "man_made", "drinking_water", "seasonal", "access", "intermittent")
        ),
        "huts": dict(
            Counter(p.tags.get("tourism") or p.tags.get("amenity") for p in near if p.category in ("hut", "bothy"))
        ),
    }


def main() -> None:
    lines_path, out_dir, *extracts = sys.argv[1:]
    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    places, per_state = read_states([Path(extract) for extract in extracts])
    print(f"{len(places):,} candidate places in {len(extracts)} state extracts")
    xs, ys = (np.asarray(values) for values in TO_METRES.transform([p.lon for p in places], [p.lat for p in places]))
    trails = json.loads(Path(lines_path).read_text())["features"]
    in_any_corridor = {radius: np.zeros(len(places), dtype=bool) for radius in RADII_KM}
    summaries = [summarise_trail(trail, places, xs, ys, in_any_corridor) for trail in trails]
    result = {
        "states": per_state,
        "trails": summaries,
        "all_trails_corridor": {
            radius: summarise_union([p for p, keep in zip(places, mask, strict=True) if keep])
            for radius, mask in in_any_corridor.items()
        },
        "whole_states_stay_and_water": load_cost([p for p in places if p.category in STAY_AND_WATER]),
        "whole_states_all_production_categories": load_cost([p for p in places if p.category not in EXTRA_CATEGORIES]),
    }
    (out / "places-along-trails.json").write_text(json.dumps(result, indent=1, ensure_ascii=False))
    for whole_states in ("whole_states_stay_and_water", "whole_states_all_production_categories"):
        print(whole_states, json.dumps(result[whole_states]))


def read_states(extracts: list[Path]) -> tuple[list[TaggedPlace], list[dict]]:
    """Every candidate place, once (state extracts overlap at their edges), and a summary per state. A state's
    counts include the places in its edge buffer, so they add up to a little more than the whole."""
    places_by_ref: dict[str, TaggedPlace] = {}
    per_state = []
    for extract in extracts:
        state_places, summary = read_state(extract)
        for place in state_places:
            places_by_ref.setdefault(place.ref, place)
        by_category = Counter(p.category for p in state_places)
        summary["stay_and_water"] = sum(by_category[c] for c in STAY_AND_WATER)
        summary["all_production_categories"] = sum(n for c, n in by_category.items() if c not in EXTRA_CATEGORIES)
        summary["by_category"] = dict(by_category.most_common())
        per_state.append(summary)
        print(json.dumps(summary))
    return list(places_by_ref.values()), per_state


def summarise_trail(trail: dict, places: list[TaggedPlace], xs, ys, in_any_corridor: dict) -> dict:
    """Places by category within each radius of one trail; marks them in in_any_corridor for the union."""
    summary = {"slug": trail["properties"]["slug"], "by_radius": {}}
    for radius, corridor in corridors(trail).items():
        mask = shapely.contains_xy(corridor, xs, ys)
        in_any_corridor[radius] |= mask
        near = [p for p, keep in zip(places, mask, strict=True) if keep]
        summary["by_radius"][radius] = dict(Counter(p.category for p in near).most_common())
        if radius == 2:
            summary["tagging_within_2km"] = tagging_detail(near)
    print(summary["slug"], {radius: sum(counts.values()) for radius, counts in summary["by_radius"].items()})
    return summary


def summarise_union(near: list[TaggedPlace]) -> dict:
    """What loading the places within one radius of any trail would cost."""
    return {
        "by_category": dict(Counter(p.category for p in near).most_common()),
        "stay_and_water": load_cost([p for p in near if p.category in STAY_AND_WATER]),
        "stay_water_shops": load_cost([p for p in near if p.category in (*STAY_AND_WATER, "shop")]),
    }


if __name__ == "__main__":
    main()
