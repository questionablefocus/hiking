"""Fetch source files into the cache directory (outside the repo)."""

import subprocess
from pathlib import Path

from .paths import UK_PBF

# Geofabrik no longer publishes a separate great-britain extract; the UK one includes Northern Ireland.
UK_PBF_URL = "https://download.geofabrik.de/europe/united-kingdom/united-kingdom-latest.osm.pbf"


def download_osm() -> None:
    download(UK_PBF_URL, UK_PBF)


def download(url: str, target: Path) -> None:
    if target.exists():
        print(f"  have {target.name}")
        return
    target.parent.mkdir(parents=True, exist_ok=True)
    partial = target.with_suffix(target.suffix + ".part")
    print(f"  fetching {url}")
    subprocess.run(["curl", "-fL", "--retry", "3", "-C", "-", "-o", str(partial), url], check=True)
    partial.rename(target)
