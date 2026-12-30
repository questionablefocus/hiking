"""Build tiny OSM files for tests: ways laid out along a line of latitude, about 70 m per 0.001 degrees of longitude."""

from dataclasses import dataclass, field
from pathlib import Path
from xml.sax.saxutils import quoteattr

from hiking_routes.config import ConfiguredRoute, Extract, NamedPoint, RunConfig
from hiking_routes.discovery import plan_run
from hiking_routes.osm_model import load_route_data
from hiking_routes.route_family import RouteFamily, stitch_route_family

LAT = 51.0
ROUTE_ID = 1
WEST_END = (0.0, LAT)
EAST_END = (0.01, LAT)


def configured_route(variant_relation_ids=(), relation_id=ROUTE_ID, slug="test-way") -> ConfiguredRoute:
    """A route walked west to east, from longitude 0 to 0.01 (about 700 m)."""
    return ConfiguredRoute(
        slug=slug,
        name="Test Way",
        relation_id=relation_id,
        variant_relation_ids=list(variant_relation_ids),
        start=NamedPoint("West end", *WEST_END),
        end=NamedPoint("East end", *EAST_END),
    )


def run_config(routes=(), discover_networks=("iwn", "nwn", "rwn"), exclusions=(), group_overrides=()) -> RunConfig:
    return RunConfig(
        extracts=[Extract("gb", "test:extract", url="unused")],
        routes=list(routes),
        discover_networks=list(discover_networks),
        exclusions=list(exclusions),
        group_overrides=list(group_overrides),
    )


def stitch_configured_family(fixture: "OsmFixture", tmp_path: Path, configured: ConfiguredRoute) -> RouteFamily:
    """Plan a run of just this configured route over the fixture, and stitch its family."""
    data = load_route_data(fixture.write(tmp_path / "route.osm"))
    plan = plan_run(run_config([configured]), data.relations, discover=False)
    return stitch_route_family(plan.routes[0], data)


@dataclass
class OsmFixture:
    nodes: dict[int, tuple[float, float]] = field(default_factory=dict)
    ways: dict[int, tuple[list[int], dict]] = field(default_factory=dict)
    relations: dict[int, tuple[list[tuple[str, int, str]], dict]] = field(default_factory=dict)

    def node(self, node_id: int, lon: float, lat: float = LAT) -> int:
        self.nodes[node_id] = (lon, lat)
        return node_id

    def way(self, way_id: int, node_ids: list[int], **tags) -> int:
        self.ways[way_id] = (node_ids, tags)
        return way_id

    def path_along(self, way_id: int, first_node_id: int, lons: list[float], **tags) -> int:
        """A way along the fixture's line of latitude, reusing the node already at a longitude (so ways connect)."""
        node_ids = []
        for offset, lon in enumerate(lons):
            existing = next((nid for nid, (x, _) in self.nodes.items() if abs(x - lon) < 1e-9), None)
            node_ids.append(existing if existing is not None else self.node(first_node_id + offset, lon))
        return self.way(way_id, node_ids, **tags)

    def relation(self, relation_id: int, members: list[tuple[str, int, str]], **tags) -> int:
        self.relations[relation_id] = (members, tags)
        return relation_id

    def write(self, path: Path) -> Path:
        lines = ['<?xml version="1.0" encoding="UTF-8"?>', '<osm version="0.6" generator="tests">']
        stamp = 'version="1" timestamp="2026-01-01T00:00:00Z"'
        for node_id, (lon, lat) in sorted(self.nodes.items()):
            lines.append(f'<node id="{node_id}" {stamp} lat="{lat}" lon="{lon}"/>')
        for way_id, (node_ids, tags) in sorted(self.ways.items()):
            lines.append(f'<way id="{way_id}" {stamp}>')
            lines += [f'<nd ref="{n}"/>' for n in node_ids]
            lines += _tags(tags)
            lines.append("</way>")
        for relation_id, (members, tags) in sorted(self.relations.items()):
            lines.append(f'<relation id="{relation_id}" {stamp}>')
            type_names = {"n": "node", "w": "way", "r": "relation"}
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
