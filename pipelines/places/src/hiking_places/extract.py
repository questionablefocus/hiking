"""From an OSM file to the places to store: read, clip to the country, merge duplicates."""

from pathlib import Path

from .clipping import places_inside
from .countries import Country
from .dedupe import merge_duplicates
from .osm_reader import read_places_and_boundary
from .place import Place


class CountryBoundaryMissingError(Exception):
    pass


def extract_places(osm_path: Path, country: Country) -> list[Place]:
    read = read_places_and_boundary(osm_path, country)
    if read.boundary is None:
        raise CountryBoundaryMissingError(
            f"{osm_path.name} has no admin_level=2 boundary with ISO3166-1={country.iso3166_1}"
        )
    return merge_duplicates(places_inside(read.places, read.boundary))
