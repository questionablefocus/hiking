"""Get a country's Geofabrik extracts (cached between runs) and cut each down to the objects the import reads."""

import hashlib
import os
import subprocess
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path

import osmium

from .categories import osmium_filter_expressions
from .corridor import Corridor, cut_trails
from .countries import Country
from .http_fetch import curl_text, with_retries

GEOFABRIK_BASE_URL = "https://download.geofabrik.de"
CACHE_DIR = Path(os.environ.get("HIKING_DATA_CACHE", Path.home() / ".cache" / "hiking-data"))


@dataclass(frozen=True)
class RegionExtract:
    path: Path
    source: str  # e.g. "geofabrik:europe/spain/galicia"
    source_timestamp: str | None  # when the extract's OSM data was last updated, ISO 8601 UTC


def download_region_extract(region: str, cache_dir: Path = CACHE_DIR) -> RegionExtract:
    """Download the extract unless the cached copy already matches Geofabrik's published checksum."""
    url = extract_url(region)
    target = cache_dir / "osm" / Path(url).name
    expected_md5 = published_md5(url)
    if target.exists() and _md5(target) == expected_md5:
        print(f"Using cached {target}")
    else:
        _download(url, target, expected_md5)
    return RegionExtract(path=target, source=region_source(region), source_timestamp=_osm_data_time(target))


def extract_url(region: str) -> str:
    """Geofabrik keeps each region's files in a folder of its own, e.g. europe/united-kingdom/united-kingdom-latest.
    (The old europe/united-kingdom-latest.osm.pbf only redirects there.)"""
    region_name = region.rsplit("/", 1)[-1]
    return f"{GEOFABRIK_BASE_URL}/{region}/{region_name}-latest.osm.pbf"


def region_source(region: str) -> str:
    return f"geofabrik:{region}"


def filter_to_places_and_boundary(extract: RegionExtract, country: Country, cache_dir: Path = CACHE_DIR) -> Path:
    """Keep candidate places and the country boundary relation (with everything they reference)."""
    output = cache_dir / "work" / f"places-{extract.path.name.removesuffix('-latest.osm.pbf')}.osm.pbf"
    output.parent.mkdir(parents=True, exist_ok=True)
    boundary_filter = [] if country.corridor else [f"r/ISO3166-1={country.iso3166_1}"]  # a corridor needs none
    command = ["osmium", "tags-filter", str(extract.path), *osmium_filter_expressions(), *boundary_filter]
    subprocess.run([*command, "--overwrite", "-o", str(output)], check=True)
    return output


def cut_corridor_trails(extract: RegionExtract, corridor: Corridor, cache_dir: Path = CACHE_DIR) -> Path:
    """The corridor's trail relations and their ways from one region's extract."""
    output = cache_dir / "work" / f"trails-{extract.path.name.removesuffix('-latest.osm.pbf')}.osm.pbf"
    return cut_trails(extract.path, corridor, output)


def published_md5(
    url: str, fetch_text: Callable[[str], str] = curl_text, sleep: Callable[[float], None] | None = None
) -> str:
    """The md5 Geofabrik publishes at url + ".md5" ("<md5>  <file name>"), retried if the fetch fails."""
    return with_retries(lambda: fetch_text(f"{url}.md5").split()[0], f"{url}.md5", sleep)


def _download(url: str, target: Path, expected_md5: str) -> None:
    print(f"Downloading {url}")
    target.parent.mkdir(parents=True, exist_ok=True)
    partial = target.with_suffix(target.suffix + ".part")
    partial.unlink(missing_ok=True)
    subprocess.run(
        [
            "curl",
            "--fail",
            "--location",
            "--connect-timeout",
            "30",
            "--retry",
            "3",
            "--retry-all-errors",
            "--silent",
            "--show-error",
            "-o",
            str(partial),
            url,
        ],
        check=True,
    )
    if _md5(partial) != expected_md5:
        partial.unlink(missing_ok=True)
        raise RuntimeError(f"{url} doesn't match its published MD5 (Geofabrik may have updated it mid-download)")
    partial.replace(target)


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
