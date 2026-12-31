"""Places along named trails only: a country can be scoped to corridors around trails instead of its boundary.

The USA's long trails cross 22 states, and nearly every place in those states is far from any trail
(docs/research/d6-spike-findings.md §3). A corridor keeps the places within a distance of the trails' ways, which come
from the trails' OSM relations in the same extracts. It's only a filter on what's imported: places store no route IDs,
and the places-near-route lookup is the same as anywhere else.
"""

import math
import subprocess
from collections.abc import Iterable, Mapping
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np
import osmium
import shapely

from .place import Place

METRES_PER_DEGREE = 111_195
OSMIUM_GETID_SOME_MISSING = 1  # a relation crossing the extract's edge references objects outside it
WAY_SIMPLIFY_M = 25  # far below the corridor radius, and it makes buffering thousands of ways quick


@dataclass(frozen=True)
class Corridor:
    """The places within radius_m of the ways of these route relations (with their stages and variants, which
    are member relations), or within a category's own radius: resupply towns lie further off a trail than its
    campsites do."""

    relation_ids: tuple[int, ...]
    radius_m: float
    radius_m_by_category: Mapping[str, float] = field(default_factory=dict)

    def radius_for(self, category: str) -> float:
        return self.radius_m_by_category.get(category, self.radius_m)


def cut_trails(extract_path: Path, corridor: Corridor, target: Path) -> Path:
    """The corridor's relations with everything they reference, from one extract: a few MB from a state's GB."""
    target.parent.mkdir(parents=True, exist_ok=True)
    id_file = target.with_suffix(".ids.txt")
    id_file.write_text("".join(f"r{relation_id}\n" for relation_id in sorted(corridor.relation_ids)))
    command = [
        "osmium",
        "getid",
        "--add-referenced",
        "--overwrite",
        "-o",
        str(target),
        str(extract_path),
        "-i",
        str(id_file),
    ]
    result = subprocess.run(command, check=False)
    if result.returncode not in (0, OSMIUM_GETID_SOME_MISSING):
        raise subprocess.CalledProcessError(result.returncode, command)
    return target


class TrailCorridors:
    """The corridor's areas, one per radius, built from the trails' ways in OSM files."""

    def __init__(self, corridor: Corridor, areas: dict[float, shapely.Geometry]):
        self.corridor = corridor
        self.areas = areas
        for area in areas.values():
            shapely.prepare(area)

    @classmethod
    def from_osm_files(cls, corridor: Corridor, osm_paths: Iterable[Path]) -> "TrailCorridors":
        lines = trail_lines(osm_paths, corridor.relation_ids)
        if not lines:
            raise LookupError(f"None of the corridor's relations {corridor.relation_ids} has ways in the extracts")
        radii = {corridor.radius_m, *corridor.radius_m_by_category.values()}
        return cls(corridor, {radius: buffered_lonlat(lines, radius) for radius in radii})

    def places_within(self, places: list[Place]) -> list[Place]:
        """The places within their category's radius of a trail."""
        kept = []
        for radius, area in self.areas.items():
            candidates = [place for place in places if self.corridor.radius_for(place.category) == radius]
            if not candidates:
                continue
            lons = np.array([place.lon for place in candidates])
            lats = np.array([place.lat for place in candidates])
            inside = shapely.contains_xy(area, lons, lats)
            kept += [place for place, is_inside in zip(candidates, inside, strict=True) if is_inside]
        return sorted(kept, key=lambda place: place.id)


def trail_lines(osm_paths: Iterable[Path], relation_ids: Iterable[int]) -> list[list[tuple[float, float]]]:
    """The ways of the relations and of every relation inside them (stages, sections), once each, from all files:
    a trail crossing from one state's extract into the next is whole."""
    osm_paths = list(osm_paths)
    members: dict[int, tuple[set[int], set[int]]] = {}  # relation → (member way IDs, member relation IDs)
    for path in osm_paths:
        for relation in osmium.FileProcessor(str(path), osmium.osm.RELATION):
            ways, relations = members.setdefault(relation.id, (set(), set()))
            for member in relation.members:
                if member.type == "w":
                    ways.add(member.ref)
                elif member.type == "r":
                    relations.add(member.ref)
    way_ids = _ways_of(relation_ids, members)
    lines: dict[int, list[tuple[float, float]]] = {}
    for path in osm_paths:
        for way in osmium.FileProcessor(str(path), osmium.osm.NODE | osmium.osm.WAY).with_locations():
            if way.is_way() and way.id in way_ids and way.id not in lines:
                coords = [(node.lon, node.lat) for node in way.nodes if node.location.valid()]
                if len(coords) >= 2:
                    lines[way.id] = coords
    return list(lines.values())


def _ways_of(relation_ids: Iterable[int], members: dict[int, tuple[set[int], set[int]]]) -> set[int]:
    way_ids: set[int] = set()
    seen: set[int] = set()
    queue = list(relation_ids)
    while queue:
        relation_id = queue.pop()
        if relation_id in seen or relation_id not in members:
            continue
        seen.add(relation_id)
        ways, relations = members[relation_id]
        way_ids |= ways
        queue += relations
    return way_ids


def buffered_lonlat(lines: list[list[tuple[float, float]]], radius_m: float) -> shapely.Geometry:
    """Everywhere within radius_m of the lines, in longitude and latitude. Each way is buffered in metres on a flat
    projection centred on it (good to well under 1% over a way's length), then the buffers are merged."""
    return shapely.union_all([_buffered_way(line, radius_m) for line in lines])


def _buffered_way(coords: list[tuple[float, float]], radius_m: float) -> shapely.Geometry:
    lon0, lat0 = coords[0]
    metres_per_degree_of_longitude = METRES_PER_DEGREE * math.cos(math.radians(lat0))
    xy = [((lon - lon0) * metres_per_degree_of_longitude, (lat - lat0) * METRES_PER_DEGREE) for lon, lat in coords]
    buffer = shapely.LineString(xy).simplify(WAY_SIMPLIFY_M).buffer(radius_m, quad_segs=4)
    return shapely.transform(
        buffer,
        lambda points: np.column_stack(
            (lon0 + points[:, 0] / metres_per_degree_of_longitude, lat0 + points[:, 1] / METRES_PER_DEGREE)
        ),
    )
