"""Get a country's Geofabrik extract (cached between runs) and cut it down to the objects the import reads."""

import hashlib
import os
import subprocess
import urllib.request
from dataclasses import dataclass
from pathlib import Path

import osmium

from .categories import osmium_filter_expressions
from .countries import Country

GEOFABRIK_BASE_URL = "https://download.geofabrik.de"
CACHE_DIR = Path(os.environ.get("HIKING_DATA_CACHE", Path.home() / ".cache" / "hiking-data"))


@dataclass(frozen=True)
class CountryExtract:
    path: Path
    source: str  # e.g. "geofabrik:europe/united-kingdom"
    source_timestamp: str | None  # when the extract's OSM data was last updated, ISO 8601 UTC


def download_country_extract(country: Country, cache_dir: Path = CACHE_DIR) -> CountryExtract:
    """Download the extract unless the cached copy already matches Geofabrik's published checksum."""
    url = extract_url(country)
    target = cache_dir / "osm" / Path(url).name
    expected_md5 = _published_md5(url)
    if target.exists() and _md5(target) == expected_md5:
        print(f"Using cached {target}")
    else:
        _download(url, target, expected_md5)
    return local_country_extract(country, target)


def extract_url(country: Country) -> str:
    """Geofabrik keeps each region's files in a folder of its own, e.g. europe/united-kingdom/united-kingdom-latest.
    (The old europe/united-kingdom-latest.osm.pbf only redirects there.)"""
    region_name = country.geofabrik_region.rsplit("/", 1)[-1]
    return f"{GEOFABRIK_BASE_URL}/{country.geofabrik_region}/{region_name}-latest.osm.pbf"


def local_country_extract(country: Country, path: Path) -> CountryExtract:
    return CountryExtract(
        path=path, source=f"geofabrik:{country.geofabrik_region}", source_timestamp=_osm_data_time(path)
    )


def filter_to_places_and_boundary(extract: CountryExtract, country: Country, cache_dir: Path = CACHE_DIR) -> Path:
    """Keep candidate places and the country boundary relation (with everything they reference)."""
    output = cache_dir / "work" / f"places-{country.code}.osm.pbf"
    output.parent.mkdir(parents=True, exist_ok=True)
    boundary_filter = f"r/ISO3166-1={country.iso3166_1}"
    command = ["osmium", "tags-filter", str(extract.path), *osmium_filter_expressions(), boundary_filter]
    subprocess.run([*command, "--overwrite", "-o", str(output)], check=True)
    return output


def _published_md5(url: str) -> str:
    with urllib.request.urlopen(f"{url}.md5", timeout=60) as response:
        return response.read().decode().split()[0]


def _download(url: str, target: Path, expected_md5: str) -> None:
    print(f"Downloading {url}")
    target.parent.mkdir(parents=True, exist_ok=True)
    partial = target.with_suffix(target.suffix + ".part")
    partial.unlink(missing_ok=True)
    subprocess.run(
        ["curl", "--fail", "--location", "--retry", "3", "--silent", "--show-error", "-o", str(partial), url],
        check=True,
    )
    if _md5(partial) != expected_md5:
        raise RuntimeError(f"{url} doesn't match its published MD5 (Geofabrik may have updated it mid-download)")
    partial.rename(target)


def _md5(path: Path) -> str:
    digest = hashlib.md5()
    with path.open("rb") as file:
        for chunk in iter(lambda: file.read(8 * 1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def _osm_data_time(path: Path) -> str | None:
    reader = osmium.io.Reader(str(path), osmium.osm.osm_entity_bits.NOTHING)
    try:
        return reader.header().get("osmosis_replication_timestamp") or None
    finally:
        reader.close()
