from dataclasses import dataclass, field
from pathlib import Path

import osmium

from .timestamps import utc_iso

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


def load_route_data(pbf_path: Path) -> OsmRouteData:
    ways: dict[int, OsmWay] = {}
    relations: dict[int, OsmRelation] = {}
    for obj in osmium.FileProcessor(str(pbf_path)).with_locations():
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
