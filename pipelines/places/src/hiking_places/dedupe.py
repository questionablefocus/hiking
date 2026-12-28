"""Merge obvious duplicates: the same category and name within a short distance (e.g. a campsite drawn twice)."""

import math
from collections import defaultdict

from .place import Place

DUPLICATE_DISTANCE_M = 300
EARTH_RADIUS_M = 6_371_008.8
METRES_PER_DEGREE_OF_LATITUDE = math.pi * EARTH_RADIUS_M / 180


def merge_duplicates(places: list[Place]) -> list[Place]:
    candidates_by_key: dict[tuple[str, str], list[Place]] = defaultdict(list)
    merged: list[Place] = []
    for place in places:
        if place.name and place.name.strip():
            candidates_by_key[(place.category, _normalised_name(place.name))].append(place)
        else:
            merged.append(place)  # unnamed places (most water points) can't be told apart, so never merge them
    for candidates in candidates_by_key.values():
        merged.extend(_merge_cluster(cluster) for cluster in _clusters_within_distance(candidates))
    return sorted(merged, key=lambda place: place.id)


def _normalised_name(name: str) -> str:
    return " ".join(name.casefold().split())


def _clusters_within_distance(places: list[Place]) -> list[list[Place]]:
    """Groups of places linked by chains of neighbours closer than DUPLICATE_DISTANCE_M."""
    if len(places) == 1:
        return [places]
    by_latitude = sorted(places, key=lambda place: place.lat)
    parent = list(range(len(by_latitude)))

    def root(index: int) -> int:
        while parent[index] != index:
            parent[index] = parent[parent[index]]
            index = parent[index]
        return index

    max_latitude_gap = DUPLICATE_DISTANCE_M / METRES_PER_DEGREE_OF_LATITUDE
    for i, place in enumerate(by_latitude):
        for j in range(i + 1, len(by_latitude)):
            other = by_latitude[j]
            if other.lat - place.lat > max_latitude_gap:
                break
            if _haversine_m(place, other) <= DUPLICATE_DISTANCE_M:
                parent[root(j)] = root(i)

    clusters: dict[int, list[Place]] = defaultdict(list)
    for index, place in enumerate(by_latitude):
        clusters[root(index)].append(place)
    return list(clusters.values())


def _merge_cluster(cluster: list[Place]) -> Place:
    """Keep the most informative place, filling its gaps (website, attributes) from the others."""
    survivor, *others = sorted(cluster, key=_survivor_preference)
    for other in others:
        survivor.website = survivor.website or other.website
        survivor.attributes = {**other.attributes, **survivor.attributes}
    return survivor


def _survivor_preference(place: Place) -> tuple:
    information = len(place.attributes) + (1 if place.website else 0)
    return (-information, not place.is_area, place.id)


def _haversine_m(a: Place, b: Place) -> float:
    lat1, lat2 = math.radians(a.lat), math.radians(b.lat)
    half_chord = (
        math.sin((lat2 - lat1) / 2) ** 2
        + math.cos(lat1) * math.cos(lat2) * math.sin(math.radians(b.lon - a.lon) / 2) ** 2
    )
    return 2 * EARTH_RADIUS_M * math.asin(math.sqrt(half_chord))
