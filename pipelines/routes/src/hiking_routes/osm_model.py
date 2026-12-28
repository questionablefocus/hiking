"""The parts of OSM the route job needs: ways with node locations, and relations with their members."""

from dataclasses import dataclass, field
from datetime import UTC, datetime
from pathlib import Path

import osmium

LonLat = tuple[float, float]


@dataclass(frozen=True)
class Member:
    type: str  # "n", "w" or "r"
    ref: int
    role: str


@dataclass
class OsmWay:
    id: int
    node_ids: list[int]
    coords: list[LonLat]
    tags: dict[str, str] = field(default_factory=dict)
    timestamp: str | None = None


@dataclass
class OsmRelation:
    id: int
    tags: dict[str, str]
    members: list[Member]
    timestamp: str | None = None


@dataclass
class OsmRouteData:
    ways: dict[int, OsmWay]
    relations: dict[int, OsmRelation]


def load_route_data(osm_path: Path) -> OsmRouteData:
    """Every way (with node locations) and relation in a small OSM file, e.g. the pilot extract."""
    ways: dict[int, OsmWay] = {}
    relations: dict[int, OsmRelation] = {}
    for obj in osmium.FileProcessor(str(osm_path)).with_locations():
        if obj.is_way():
            located_nodes = [node for node in obj.nodes if node.location.valid()]
            ways[obj.id] = OsmWay(
                id=obj.id,
                node_ids=[node.ref for node in located_nodes],
                coords=[(node.lon, node.lat) for node in located_nodes],
                tags=dict(obj.tags),
                timestamp=utc_iso(obj.timestamp),
            )
        elif obj.is_relation():
            relations[obj.id] = OsmRelation(
                id=obj.id,
                tags=dict(obj.tags),
                members=[Member(m.type, m.ref, m.role) for m in obj.members],
                timestamp=utc_iso(obj.timestamp),
            )
    return OsmRouteData(ways=ways, relations=relations)


def extract_timestamp(osm_path: Path) -> str | None:
    """When the extract's data was cut, from its header (osmosis_replication_timestamp, as Geofabrik writes it)."""
    reader = osmium.io.Reader(str(osm_path), osmium.osm.osm_entity_bits.NOTHING)
    try:
        return reader.header().get("osmosis_replication_timestamp") or None
    finally:
        reader.close()


def utc_iso(moment: datetime | None) -> str | None:
    """ISO 8601 in UTC with a trailing Z, e.g. 2026-12-28T14:40:00Z."""
    if moment is None:
        return None
    return moment.astimezone(UTC).replace(microsecond=0).isoformat().replace("+00:00", "Z")
