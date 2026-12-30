"""core.routes rows (docs/schema.md) built from a stitched relation and its elevation profile."""

import json
import math
import re
from collections import Counter
from dataclasses import dataclass, fields

from .elevation import ElevationProfile
from .geo import geodesic_length_m
from .osm_model import OsmWay
from .route_family import Kind, StitchedRelation

BBOX_DECIMALS = 5  # about 1 m
METRES_PER_UNIT = {"": 1000.0, "km": 1000.0, "m": 1.0, "mi": 1609.344, "miles": 1609.344, "nmi": 1852.0}


@dataclass(frozen=True)
class RouteRow:
    """One core.routes row. Field order is column order."""

    id: str
    slug: str
    kind: Kind
    parent_id: str | None
    position: int | None
    source: str
    source_ref: str
    countries: str  # JSON array
    name: str  # what the app shows: the config's display name, OSM's name:en or its name (importer.display_name)
    local_name: str | None  # OSM's name when it differs from name, e.g. "Camiño Francés"; searched too
    ref: str | None
    network: str | None
    operator: str | None
    website: str | None
    waymark: str | None
    distance_m: int
    distance_official_m: int | None
    ferry_m: int
    piece_count: int
    max_gap_m: int
    ascent_m: int | None
    descent_m: int | None
    min_ele_m: int | None
    max_ele_m: int | None
    roundtrip: int
    sac_scale_share: str  # JSON object
    surface_share: str  # JSON object
    min_lon: float
    min_lat: float
    max_lon: float
    max_lat: float
    geometry_key: str
    profile_key: str
    imported_at: str
    source_updated_at: str | None

    @classmethod
    def columns(cls) -> list[str]:
        return [field.name for field in fields(cls)]

    def values(self) -> list:
        return [getattr(self, column) for column in self.columns()]


def route_id(relation_id: int) -> str:
    return f"osm:relation:{relation_id}"


def object_key_prefix(relation_id: int) -> str:
    """R2 keys can't sensibly hold colons, so the ID's colons become dashes."""
    return f"routes/osm-relation-{relation_id}"


def build_route_row(
    stitched: StitchedRelation,
    *,
    slug: str,
    name: str,
    local_name: str | None,
    parent_relation_id: int | None,
    profile: ElevationProfile,
    countries: list[str],
    imported_at: str,
    official_distance_m: int | None = None,
) -> RouteRow:
    relation_id, tags, line = stitched.relation.id, stitched.relation.tags, stitched.line
    prefix = object_key_prefix(relation_id)
    coords = [coord for piece in line.pieces for coord in piece.coords]
    lons, lats = [lon for lon, _ in coords], [lat for _, lat in coords]
    has_heights = not any(math.isnan(height) for height in profile.elevations_m)
    climb = profile.climb if has_heights else None
    return RouteRow(
        id=route_id(relation_id),
        slug=slug,
        kind=stitched.kind,
        parent_id=route_id(parent_relation_id) if parent_relation_id is not None else None,
        position=stitched.position,
        source="osm",
        source_ref=f"relation/{relation_id}",
        countries=json.dumps(countries),
        name=name,
        local_name=local_name,
        ref=tags.get("ref"),
        network=tags.get("network"),
        operator=tags.get("operator"),
        website=tags.get("website"),
        waymark=tags.get("osmc:symbol"),
        distance_m=round(line.length_m),
        distance_official_m=official_distance_m or parse_distance_tag(tags.get("distance")),
        ferry_m=round(sum(gap.distance_m for gap in line.ferry_gaps)),
        piece_count=len(line.pieces),
        max_gap_m=round(max((gap.distance_m for gap in line.missing_gaps), default=0)),
        ascent_m=round(climb.ascent_m) if climb else None,
        descent_m=round(climb.descent_m) if climb else None,
        min_ele_m=round(profile.min_m) if has_heights else None,
        max_ele_m=round(profile.max_m) if has_heights else None,
        roundtrip=int(tags.get("roundtrip") == "yes"),
        sac_scale_share=json.dumps(length_share(stitched.ways, "sac_scale")),
        surface_share=json.dumps(length_share(stitched.ways, "surface")),
        min_lon=round(min(lons), BBOX_DECIMALS),
        min_lat=round(min(lats), BBOX_DECIMALS),
        max_lon=round(max(lons), BBOX_DECIMALS),
        max_lat=round(max(lats), BBOX_DECIMALS),
        geometry_key=f"{prefix}/geometry.geojson",
        profile_key=f"{prefix}/profile.json",
        imported_at=imported_at,
        source_updated_at=stitched.edited_at,
    )


def parse_distance_tag(value: str | None) -> int | None:
    """The OSM distance tag in metres: "154", "431 km", "134.5 km", "100 mi". A bare number is kilometres."""
    if not value:
        return None
    match = re.fullmatch(r"\s*(\d+(?:[.,]\d+)?)\s*([a-z]*)\s*", value.lower())
    if not match or match.group(2) not in METRES_PER_UNIT:
        return None
    return round(float(match.group(1).replace(",", ".")) * METRES_PER_UNIT[match.group(2)])


def length_share(ways: list[OsmWay], tag: str) -> dict[str, float]:
    """Percent of the walked length per value of a way tag, largest first. Untagged ways count as "unknown".
    Ferry ways aren't walked, so they're left out."""
    lengths: Counter[str] = Counter()
    for way in ways:
        if way.tags.get("route") != "ferry":
            lengths[way.tags.get(tag, "unknown")] += geodesic_length_m(way.coords)
    total = sum(lengths.values())
    if total == 0:
        return {}
    shares = {value: round(100 * length / total, 1) for value, length in lengths.most_common()}
    return {value: share for value, share in shares.items() if share > 0}
