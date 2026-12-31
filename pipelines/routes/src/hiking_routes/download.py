"""Fetch large source files into the cache directory, resuming partial downloads and reusing what's there."""

import hashlib
import subprocess
from collections.abc import Callable
from pathlib import Path

from .http_fetch import curl_text, with_retries


def download(url: str, target: Path, *, resume: bool = True) -> Path:
    """Download url to target unless it's already there."""
    if target.exists():
        print(f"  have {target.name}")
        return target
    partial = _fetch_partial(url, target, resume=resume)
    partial.replace(target)
    return target


def download_verified(url: str, target: Path) -> Path:
    """Download url to target, checked against the md5 the server publishes at url + ".md5" (as Geofabrik does).

    A cached copy is kept only while it matches the published md5, so a newer extract replaces it.
    """
    expected_md5 = read_published_md5(url)
    if target.exists() and file_md5(target) == expected_md5:
        print(f"  have {target.name}")
        return target
    if target.exists():
        print(f"  {target.name} is out of date")
    partial = _fetch_partial(url, target, resume=False)
    if file_md5(partial) != expected_md5:
        partial.unlink(missing_ok=True)
        raise RuntimeError(f"{url} doesn't match its published md5 {expected_md5}")
    partial.replace(target)
    return target


def _fetch_partial(url: str, target: Path, *, resume: bool) -> Path:
    target.parent.mkdir(parents=True, exist_ok=True)
    partial = target.with_suffix(target.suffix + ".part")
    if not resume:
        partial.unlink(missing_ok=True)
    print(f"  fetching {url}")
    command = ["curl", "-fsSL", "--connect-timeout", "30", "--retry", "3", "--retry-all-errors"]
    if resume:
        command += ["-C", "-"]
    command += ["-o", str(partial), url]
    subprocess.run(command, check=True)
    return partial


def read_published_md5(
    url: str, fetch_text: Callable[[str], str] = curl_text, sleep: Callable[[float], None] | None = None
) -> str:
    """The md5 published at url + ".md5" ("<md5>  <file name>"), retried if the fetch fails."""
    return with_retries(lambda: fetch_text(f"{url}.md5").split()[0], f"{url}.md5", sleep)


def file_md5(path: Path) -> str:
    digest = hashlib.md5()
    with path.open("rb") as file:
        for chunk in iter(lambda: file.read(1 << 22), b""):
            digest.update(chunk)
    return digest.hexdigest()
