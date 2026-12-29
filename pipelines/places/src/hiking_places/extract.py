"""From an OSM file to the places to store: read, clip to the country, merge duplicates."""

from pathlib import Path

from .clipping import places_inside
from .countries import Country
from .dedupe import merge_duplicates
from .osm_reader import read_places_and_boundary
from .place import Place


def extract_places(osm_path: Path, country: Country) -> list[Place]:
    """The country's places in the file. Without a country boundary to clip to, every place in the file is kept: a
    regional extract never has the whole country's boundary, and Spain's and France's reach outside their
    extracts (maritime borders, overseas territories). Clipping removes under 0.5% of places where it works
    (data-spike/d5/FINDINGS.md §5), and a place in two countries' extracts is still one row."""
    read = read_places_and_boundary(osm_path, country)
    if read.boundary is None:
        print(
            f"WARNING: {osm_path.name} has no complete admin_level=2 boundary with ISO3166-1={country.iso3166_1}; "
            "keeping every place in it unclipped"
        )
        return merge_duplicates(read.places)
    return merge_duplicates(places_inside(read.places, read.boundary))
