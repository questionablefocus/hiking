"""From a country's OSM files to the places to store: read, keep the country's categories, clip to the country,
merge duplicates."""

from pathlib import Path

from .clipping import places_inside
from .corridor import TrailCorridors
from .countries import Country
from .dedupe import merge_duplicates
from .osm_reader import read_places_and_boundary
from .place import Place


def extract_places(osm_paths: list[Path], country: Country, trail_paths: list[Path] | None = None) -> list[Place]:
    """The country's places in its files (one per Geofabrik region). An object in two regions' files is read once.

    Without a country boundary to clip to, every place is kept: a regional extract never has the whole country's
    boundary, and Spain's and France's reach outside their extracts (maritime borders, overseas territories).
    Clipping removes under 0.5% of places where it works (docs/research/d5-spike-findings.md §5).

    A country scoped to a corridor (the USA's long trails) keeps the places along its trails instead, whose
    relations are in trail_paths, and isn't clipped."""
    places_by_id: dict[str, Place] = {}
    boundary = None
    for osm_path in osm_paths:
        read = read_places_and_boundary(osm_path, country)
        boundary = boundary or read.boundary
        for place in read.places:
            if place.category in country.categories:
                places_by_id.setdefault(place.id, place)
    places = list(places_by_id.values())
    if country.corridor:
        corridors = TrailCorridors.from_osm_files(country.corridor, trail_paths or [])
        return merge_duplicates(corridors.places_within(places))
    if boundary is None:
        names = ", ".join(path.name for path in osm_paths)
        print(
            f"WARNING: {names} has no complete admin_level=2 boundary with ISO3166-1={country.iso3166_1}; "
            "keeping every place unclipped"
        )
        return merge_duplicates(places)
    return merge_duplicates(places_inside(places, boundary))
