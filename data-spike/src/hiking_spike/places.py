"""Step: extract places from the UK extract, count them near each pilot route, and list South Downs Way stays."""

import json
from collections import Counter
from dataclasses import asdict, dataclass
from typing import NamedTuple

import numpy as np
import osmium
import shapely

from .artifacts import read_stitched_pieces, write_results
from .config import load_pilot_routes
from .corridor import RouteCorridor
from .paths import OUTPUT_DIR, SEED_DIR, UK_PLACES_PBF, WORK_DIR
from .places_categories import ALL_CATEGORIES, PLACES_TO_STAY, SETTLEMENT_PLACE_VALUES, categorise
from .south_downs_way_list import render_south_downs_way_list
from .timestamps import now_utc_iso, utc_iso

UK_PLACES_JSONL = WORK_DIR / "uk-places.jsonl"
COUNT_RADII_M = (1000, 2000, 5000)
STAYS_RADIUS_M = 2000  # the South Downs Way list, website share and seed sample all use 2 km
SEED_SAMPLE_ROUTES = ("south-downs-way", "west-highland-way")
PLACES_SAMPLE = SEED_DIR / "places-sample.json"
SOUTH_DOWNS_WAY_LIST = OUTPUT_DIR / "south-downs-way-places.md"
ATTRIBUTE_TAGS = (
    "website",
    "url",
    "contact:website",
    "phone",
    "contact:phone",
    "email",
    "fee",
    "capacity",
    "opening_hours",
    "operator",
    "stars",
    "rooms",
    "beds",
    "access",
    "backpacker",
    "tents",
    "caravans",
    "drinking_water",
    "toilets",
    "shower",
    "addr:street",
    "addr:city",
    "addr:postcode",
    "description",
)


@dataclass
class Place:
    id: str
    source: str
    source_ref: str
    category: str
    name: str | None
    lat: float
    lon: float
    attributes: dict
    source_updated_at: str | None

    @property
    def website(self) -> str | None:
        return self.attributes.get("website") or self.attributes.get("contact:website") or self.attributes.get("url")


class NearbyPlace(NamedTuple):
    place: Place
    off_route_m: float
    along_route_m: float

    @property
    def is_stay_within_radius(self) -> bool:
        return self.off_route_m <= STAYS_RADIUS_M and self.place.category in PLACES_TO_STAY


# --- Reading places from OSM -----------------------------------------------------------------------


class _PlaceCollector(osmium.SimpleHandler):
    def __init__(self):
        super().__init__()
        self.places: list[Place] = []
        self.settlements: list[dict] = []

    def node(self, node):
        tags = dict(node.tags)
        if tags.get("place") in SETTLEMENT_PLACE_VALUES and "name" in tags:
            self.settlements.append(
                {"name": tags["name"], "place": tags["place"], "lon": node.location.lon, "lat": node.location.lat}
            )
        self._add(f"node:{node.id}", tags, node.location.lon, node.location.lat, node.timestamp)

    def way(self, way):
        if way.is_closed():
            return  # closed ways arrive again as areas
        located = [(n.lon, n.lat) for n in way.nodes if n.location.valid()]
        if located:
            lon, lat = np.mean(located, axis=0)
            self._add(f"way:{way.id}", dict(way.tags), lon, lat, way.timestamp)

    def area(self, area):
        tags = dict(area.tags)
        if categorise(tags) is None:
            return
        rings = [[(n.lon, n.lat) for n in ring] for ring in area.outer_rings()]
        rings = [ring for ring in rings if len(ring) >= 4]
        if not rings:
            return
        centroid = shapely.MultiPolygon([shapely.Polygon(ring) for ring in rings]).centroid
        kind = "way" if area.from_way() else "relation"
        self._add(f"{kind}:{area.orig_id()}", tags, centroid.x, centroid.y, area.timestamp)

    def _add(self, osm_ref: str, tags: dict, lon: float, lat: float, timestamp) -> None:
        category = categorise(tags)
        if category is None:
            return
        self.places.append(
            Place(
                id=f"osm:{osm_ref}",
                source="osm",
                source_ref=osm_ref,
                category=category,
                name=tags.get("name"),
                lat=round(lat, 6),
                lon=round(lon, 6),
                attributes={key: tags[key] for key in ATTRIBUTE_TAGS if key in tags},
                source_updated_at=utc_iso(timestamp),
            )
        )


def read_uk_places() -> tuple[list[Place], list[dict]]:
    collector = _PlaceCollector()
    collector.apply_file(str(UK_PLACES_PBF), locations=True)
    return collector.places, collector.settlements


def load_uk_places() -> list[Place]:
    with UK_PLACES_JSONL.open() as lines:
        return [Place(**json.loads(line)) for line in lines]


# --- The step --------------------------------------------------------------------------------------


def analyse_places() -> dict:
    places, settlements = read_uk_places()
    save_uk_places(places)
    lons = np.array([p.lon for p in places])
    lats = np.array([p.lat for p in places])
    results = {
        "uk_counts_by_category": count_by_category(places),
        "uk_places_with_website_pct": round(100 * sum(1 for p in places if p.website) / len(places), 1),
        "routes": {},
    }
    nearby_by_route: dict[str, list[NearbyPlace]] = {}
    for route in load_pilot_routes():
        corridor = RouteCorridor(read_stitched_pieces(route.slug))
        indexes, off_route, along = corridor.locate(lons, lats, max(COUNT_RADII_M))
        nearby = [NearbyPlace(places[i], float(d), float(a)) for i, d, a in zip(indexes, off_route, along, strict=True)]
        nearby_by_route[route.slug] = nearby
        results["routes"][route.slug] = {
            **{
                f"within_{radius // 1000}km": count_by_category([n.place for n in nearby if n.off_route_m <= radius])
                for radius in COUNT_RADII_M
            },
            "stays_with_website_within_2km_pct": website_share([n.place for n in nearby if n.is_stay_within_radius]),
        }
        print(f"{route.name}: {len(nearby)} places within 5 km")

    write_results("places", results)
    write_places_seed_sample(nearby_by_route)
    write_south_downs_way_list(nearby_by_route["south-downs-way"], settlements)
    return results


def save_uk_places(places: list[Place]) -> None:
    """Cache every UK place, so the volumes step can build a real places database without re-reading the PBF."""
    WORK_DIR.mkdir(parents=True, exist_ok=True)
    with UK_PLACES_JSONL.open("w") as out:
        for place in places:
            out.write(json.dumps(asdict(place), ensure_ascii=False) + "\n")


def count_by_category(places: list[Place]) -> dict[str, int]:
    counts = Counter(place.category for place in places)
    return {category: counts.get(category, 0) for category in ALL_CATEGORIES}


def website_share(places: list[Place]) -> float | None:
    return round(100 * sum(1 for p in places if p.website) / len(places), 1) if places else None


def write_places_seed_sample(nearby_by_route: dict[str, list[NearbyPlace]]) -> None:
    """Every place within 2 km of the sample routes, as places-table rows (format in output/seed/README.md)."""
    sample = {
        nearby.place.id: nearby.place
        for slug in SEED_SAMPLE_ROUTES
        for nearby in nearby_by_route[slug]
        if nearby.off_route_m <= STAYS_RADIUS_M
    }
    imported_at = now_utc_iso()
    rows = [{**asdict(place), "imported_at": imported_at} for place in sorted(sample.values(), key=lambda p: p.id)]
    PLACES_SAMPLE.parent.mkdir(parents=True, exist_ok=True)
    PLACES_SAMPLE.write_text(json.dumps(rows, ensure_ascii=False, separators=(",", ":")))
    print(f"wrote {len(rows)} sample places")


def write_south_downs_way_list(nearby: list[NearbyPlace], settlements: list[dict]) -> None:
    stays = sorted((n for n in nearby if n.is_stay_within_radius), key=lambda n: n.along_route_m)
    SOUTH_DOWNS_WAY_LIST.write_text(render_south_downs_way_list(stays, settlements, now_utc_iso()[:10]))
