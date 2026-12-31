"""Read candidate places and the country boundary from an OSM file in one pass."""

from dataclasses import dataclass, field
from datetime import UTC, datetime
from pathlib import Path

import numpy as np
import osmium
import shapely

from .categories import categorise
from .countries import Country
from .place import Place, place_from_osm


@dataclass
class OsmPlacesRead:
    places: list[Place] = field(default_factory=list)
    boundary: shapely.MultiPolygon | None = None


class _PlacesAndBoundaryHandler(osmium.SimpleHandler):
    def __init__(self, country: Country):
        super().__init__()
        self.country = country
        self.result = OsmPlacesRead()

    def node(self, node):
        if not node.tags:
            return  # most nodes are untagged way vertices, and categorising them all is the slowest part of a read
        category = categorise(node.tags)
        if category is not None:
            self._add_place("node", node.id, category, node.tags, node.location.lon, node.location.lat, node.timestamp)

    def way(self, way):
        if way.is_closed():
            return  # closed ways arrive again as areas
        category = categorise(way.tags)
        if category is None:
            return
        located = [(node.lon, node.lat) for node in way.nodes if node.location.valid()]
        if located:
            lon, lat = np.mean(located, axis=0)
            self._add_place("way", way.id, category, way.tags, lon, lat, way.timestamp)

    def area(self, area):
        if self._is_country_boundary(area.tags):
            if (geometry := _area_geometry(area)) is not None:
                self.result.boundary = geometry
            return
        category = categorise(area.tags)
        geometry = _area_geometry(area) if category is not None else None
        if geometry is not None:
            osm_type = "way" if area.from_way() else "relation"
            centroid = geometry.centroid
            self._add_place(osm_type, area.orig_id(), category, area.tags, centroid.x, centroid.y, area.timestamp)

    def _is_country_boundary(self, tags) -> bool:
        return (
            tags.get("boundary") == "administrative"
            and tags.get("admin_level") == "2"
            and tags.get("ISO3166-1") == self.country.iso3166_1
        )

    def _add_place(
        self, osm_type: str, osm_id: int, category: str, tags, lon: float, lat: float, timestamp: datetime
    ) -> None:
        self.result.places.append(
            place_from_osm(
                osm_type,
                osm_id,
                category,
                dict(tags),
                float(lon),
                float(lat),
                _utc_iso(timestamp),
                self.country.code,
            )
        )


def read_places_and_boundary(osm_path: Path, country: Country) -> OsmPlacesRead:
    handler = _PlacesAndBoundaryHandler(country)
    handler.apply_file(str(osm_path), locations=True)
    return handler.result


def _area_geometry(area) -> shapely.MultiPolygon | None:
    polygons = []
    for outer in area.outer_rings():
        shell = [(node.lon, node.lat) for node in outer]
        holes = [[(node.lon, node.lat) for node in inner] for inner in area.inner_rings(outer)]
        if len(shell) >= 4:
            polygons.append(shapely.Polygon(shell, [hole for hole in holes if len(hole) >= 4]))
    return shapely.MultiPolygon(polygons) if polygons else None


def _utc_iso(timestamp: datetime) -> str | None:
    if timestamp.year < 1971:  # osmium reports a missing timestamp as the epoch
        return None
    return timestamp.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")
