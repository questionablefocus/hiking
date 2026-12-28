"""Build tiny OSM files for tests: a square country boundary with places dotted around inside and outside it."""

from dataclasses import dataclass, field
from itertools import count
from pathlib import Path
from xml.sax.saxutils import quoteattr

# The fixture country is a 1 x 1 degree square in southern England.
COUNTRY_WEST, COUNTRY_SOUTH, COUNTRY_EAST, COUNTRY_NORTH = -1.0, 50.5, 0.0, 51.5
INSIDE_LON, INSIDE_LAT = -0.5, 51.0
METRES_PER_DEGREE_OF_LATITUDE = 111_195


def north_of(lat: float, metres: float) -> float:
    return lat + metres / METRES_PER_DEGREE_OF_LATITUDE


@dataclass
class OsmFixture:
    nodes: dict[int, tuple[float, float, dict]] = field(default_factory=dict)
    ways: dict[int, tuple[list[int], dict]] = field(default_factory=dict)
    relations: dict[int, tuple[list[tuple[str, int, str]], dict]] = field(default_factory=dict)
    _untagged_node_ids: count = field(default_factory=lambda: count(900_000))

    def node(self, node_id: int, lon: float = INSIDE_LON, lat: float = INSIDE_LAT, **tags) -> int:
        self.nodes[node_id] = (lon, lat, tags)
        return node_id

    def way(self, way_id: int, node_ids: list[int], **tags) -> int:
        self.ways[way_id] = (node_ids, tags)
        return way_id

    def closed_square(self, way_id: int, west: float, south: float, east: float, north: float, **tags) -> int:
        corners = [(west, south), (east, south), (east, north), (west, north)]
        node_ids = [self.node(next(self._untagged_node_ids), lon, lat) for lon, lat in corners]
        return self.way(way_id, [*node_ids, node_ids[0]], **tags)

    def relation(self, relation_id: int, members: list[tuple[str, int, str]], **tags) -> int:
        self.relations[relation_id] = (members, tags)
        return relation_id

    def country_boundary(self, iso_code: str = "GB") -> None:
        outline = self.closed_square(1, COUNTRY_WEST, COUNTRY_SOUTH, COUNTRY_EAST, COUNTRY_NORTH)
        self.relation(
            1,
            [("w", outline, "outer")],
            type="boundary",
            boundary="administrative",
            admin_level="2",
            **{"ISO3166-1": iso_code},
        )

    def write(self, path: Path) -> Path:
        lines = ['<?xml version="1.0" encoding="UTF-8"?>', '<osm version="0.6" generator="tests">']
        stamp = 'version="1" timestamp="2026-01-01T00:00:00Z"'
        for node_id, (lon, lat, tags) in sorted(self.nodes.items()):
            lines.append(f'<node id="{node_id}" {stamp} lat="{lat}" lon="{lon}">')
            lines += _tags(tags)
            lines.append("</node>")
        for way_id, (node_ids, tags) in sorted(self.ways.items()):
            lines.append(f'<way id="{way_id}" {stamp}>')
            lines += [f'<nd ref="{n}"/>' for n in node_ids]
            lines += _tags(tags)
            lines.append("</way>")
        type_names = {"n": "node", "w": "way", "r": "relation"}
        for relation_id, (members, tags) in sorted(self.relations.items()):
            lines.append(f'<relation id="{relation_id}" {stamp}>')
            lines += [
                f'<member type="{type_names[t]}" ref="{ref}" role={quoteattr(role)}/>' for t, ref, role in members
            ]
            lines += _tags(tags)
            lines.append("</relation>")
        lines.append("</osm>")
        path.write_text("\n".join(lines))
        return path


def _tags(tags: dict) -> list[str]:
    return [f"<tag k={quoteattr(k)} v={quoteattr(str(v))}/>" for k, v in tags.items()]
