"""Keep only places inside the country. Geofabrik extracts include a buffer across borders and out to sea."""

import numpy as np
import shapely

from .place import Place


def places_inside(places: list[Place], boundary: shapely.MultiPolygon) -> list[Place]:
    shapely.prepare(boundary)
    lons = np.array([place.lon for place in places])
    lats = np.array([place.lat for place in places])
    inside = shapely.contains_xy(boundary, lons, lats)
    return [place for place, is_inside in zip(places, inside, strict=True) if is_inside]
