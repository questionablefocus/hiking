"""Fetch large source files into the cache directory, resuming partial downloads and reusing what's there."""

import hashlib
import subprocess
import time
import urllib.request
from pathlib import Path


def download(url: str, target: Path) -> Path:
    """Download url to target unless it's already there."""
    if target.exists():
        print(f"  have {target.name}")
        return target
    target.parent.mkdir(parents=True, exist_ok=True)
    partial = target.with_suffix(target.suffix + ".part")
    print(f"  fetching {url}")
    subprocess.run(["curl", "-fsSL", "--retry", "3", "-C", "-", "-o", str(partial), url], check=True)
    partial.rename(target)
    return target


def download_verified(url: str, target: Path) -> Path:
    """Download url to target, checked against the md5 the server publishes at url + ".md5" (as Geofabrik does).

    A cached copy is kept only while it matches the published md5, so a newer extract replaces it.
    """
    expected_md5 = read_published_md5(url)
    if target.exists() and file_md5(target) != expected_md5:
        print(f"  {target.name} is out of date")
        target.unlink()
    download(url, target)
    if file_md5(target) != expected_md5:
        target.unlink()
        raise RuntimeError(f"{url} doesn't match its published md5 {expected_md5}")
    return target


def read_published_md5(url: str, attempts: int = 3) -> str:
    for attempt in range(1, attempts + 1):
        try:
            with urllib.request.urlopen(url + ".md5", timeout=60) as response:
                return response.read().decode().split()[0]
        except OSError:  # includes URLError and timeouts
            if attempt == attempts:
                raise
            print(f"  retrying {url}.md5")
            time.sleep(10 * attempt)
    raise AssertionError("unreachable")


def file_md5(path: Path) -> str:
    digest = hashlib.md5()
    with path.open("rb") as file:
        for chunk in iter(lambda: file.read(1 << 22), b""):
            digest.update(chunk)
    return digest.hexdigest()
