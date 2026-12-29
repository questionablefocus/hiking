"""Places within 2 km of each route, categorised by the production places code, with every OSM tag kept so we can
see how albergues and mountain huts are tagged.

uv run --project pipelines/places --with pyproj python -I data-spike/d5/places_along_routes.py \
    <lines.geojson> <out-dir> <extract.osm.pbf>...

lines.geojson comes from routes_report.py. Each extract is cut down to candidate places with the production
osmium filter first (cached next to it in ~/.cache/hiking-data/work/d5).
"""

import json
import re
import subprocess
import sys
from collections import Counter, defaultdict
from dataclasses import dataclass
from pathlib import Path

import shapely
from hiking_places.categories import CATEGORIES, osmium_filter_expressions
from hiking_places.countries import Country
from hiking_places.osm_reader import _PlacesAndBoundaryHandler
from pyproj import Transformer

WORK_DIR = Path.home() / ".cache" / "hiking-data" / "work" / "d5"
RADIUS_M = 2000
STAY_CATEGORIES = ("campsite", "bothy", "hut", "hostel", "guesthouse", "hotel")
ALBERGUE_NAME = re.compile(r"albergue|alberg|albergaria|refugio de peregrinos|pilgrim", re.IGNORECASE)


@dataclass
class TaggedPlace:
    osm_ref: str
    category: str
    lon: float
    lat: float
    tags: dict[str, str]


class _TaggedPlacesHandler(_PlacesAndBoundaryHandler):
    """The production reader, keeping every tag rather than the stored subset."""

    def __init__(self):
        super().__init__(Country(code="xx", geofabrik_region="unused"))
        self.tagged: list[TaggedPlace] = []

    def _add_place(self, osm_type, osm_id, category, tags, lon, lat, timestamp) -> None:
        self.tagged.append(TaggedPlace(f"{osm_type}/{osm_id}", category, float(lon), float(lat), dict(tags)))


def read_tagged_places(extract: Path) -> list[TaggedPlace]:
    filtered = WORK_DIR / f"places-{extract.name.removesuffix('-latest.osm.pbf')}.osm.pbf"
    if not filtered.exists():
        command = ["osmium", "tags-filter", str(extract), *osmium_filter_expressions(), "--overwrite", "-o"]
        subprocess.run([*command, str(filtered)], check=True)
    handler = _TaggedPlacesHandler()
    handler.apply_file(str(filtered), locations=True)
    return handler.tagged


def places_near(route: dict, places: list[TaggedPlace]) -> list[TaggedPlace]:
    coords = [coord for line in route["geometry"]["coordinates"] for coord in line]
    centre_lon = sum(lon for lon, _ in coords) / len(coords)
    zone = int((centre_lon + 180) // 6) + 1
    to_metres = Transformer.from_crs("EPSG:4326", f"EPSG:{32600 + zone}", always_xy=True)
    lines = [
        shapely.LineString(list(zip(*to_metres.transform(*zip(*line, strict=True)), strict=True)))
        for line in route["geometry"]["coordinates"]
    ]
    corridor = shapely.MultiLineString(lines).buffer(RADIUS_M)
    shapely.prepare(corridor)
    xs, ys = to_metres.transform([p.lon for p in places], [p.lat for p in places])
    inside = shapely.contains_xy(corridor, xs, ys)
    return [place for place, keep in zip(places, inside, strict=True) if keep]


def has_any(tags: dict, keys: tuple[str, ...]) -> bool:
    return any(tags.get(key) for key in keys)


def summarise(slug: str, near: list[TaggedPlace]) -> dict:
    by_category = Counter(place.category for place in near)
    hostels = [place for place in near if place.category == "hostel"]
    huts = [place for place in near if place.category in ("hut", "bothy")]
    stays = [place for place in near if place.category in STAY_CATEGORIES]
    albergue_like = [place for place in near if ALBERGUE_NAME.search(place.tags.get("name", ""))]
    hostel_keys = Counter(key for place in hostels for key in place.tags)
    return {
        "slug": slug,
        "by_category": {category: by_category[category] for category in CATEGORIES},
        "stays": len(stays),
        "stays_with_website": sum(has_any(p.tags, ("website", "contact:website", "url")) for p in stays),
        "stays_with_phone": sum(has_any(p.tags, ("phone", "contact:phone", "contact:mobile")) for p in stays),
        "stays_unnamed": sum(not p.tags.get("name") for p in stays),
        "hostels": len(hostels),
        "hostels_with_website": sum(has_any(p.tags, ("website", "contact:website", "url")) for p in hostels),
        "hostels_with_phone": sum(has_any(p.tags, ("phone", "contact:phone", "contact:mobile")) for p in hostels),
        "hostel_tag_keys": dict(hostel_keys.most_common(40)),
        "hostel_values": {
            key: dict(Counter(p.tags[key] for p in hostels if key in p.tags).most_common(12))
            for key in (
                "hostel",
                "pilgrims",
                "albergue",
                "operator:type",
                "guest_house",
                "access",
                "fee",
                "reservation",
                "beds",
                "capacity",
                "pilgrim",
                "hostel:type",
            )
        },
        "albergue_named": {
            "total": len(albergue_like),
            "by_category": dict(Counter(p.category for p in albergue_like)),
        },
        "huts": len(huts),
        "hut_values": {
            key: dict(Counter(p.tags[key] for p in huts if key in p.tags).most_common(12))
            for key in (
                "tourism",
                "capacity",
                "beds",
                "reservation",
                "operator",
                "opening_hours",
                "fee",
                "seasonal",
                "website",
                "contact:website",
                "phone",
                "contact:phone",
            )
        },
        "hut_tagged": {
            key: sum(1 for p in huts if p.tags.get(key))
            for key in (
                "name",
                "capacity",
                "beds",
                "reservation",
                "operator",
                "opening_hours",
                "website",
                "contact:website",
                "phone",
                "contact:phone",
                "email",
                "contact:email",
                "ele",
            )
        },
        "unrecorded_stays": _unrecorded_stays(near),
    }


def _unrecorded_stays(near: list[TaggedPlace]) -> dict:
    """Albergue-named objects the categories put somewhere other than a place to stay."""
    return dict(
        Counter(
            p.category
            for p in near
            if p.category not in STAY_CATEGORIES and ALBERGUE_NAME.search(p.tags.get("name", ""))
        )
    )


def main() -> None:
    lines_path, out_dir, *extracts = sys.argv[1:]
    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    places_by_ref: dict[str, TaggedPlace] = {}
    for extract in extracts:
        for place in read_tagged_places(Path(extract)):
            places_by_ref.setdefault(place.osm_ref, place)  # extracts overlap at their edges
    places = list(places_by_ref.values())
    print(f"{len(places):,} candidate places in {len(extracts)} extracts")
    summaries, listings = [], defaultdict(list)
    for route in json.loads(Path(lines_path).read_text())["features"]:
        slug = route["properties"]["slug"]
        near = places_near(route, places)
        summaries.append(summarise(slug, near))
        listings[slug] = [
            {"ref": p.osm_ref, "category": p.category, "lat": p.lat, "lon": p.lon, "tags": p.tags}
            for p in near
            if p.category in STAY_CATEGORIES
        ]
    (out / "summary.json").write_text(json.dumps(summaries, indent=1, ensure_ascii=False))
    (out / "stays.json").write_text(json.dumps(listings, ensure_ascii=False))
    for summary in summaries:
        print(summary["slug"], summary["by_category"], "stays", summary["stays"])


if __name__ == "__main__":
    main()
