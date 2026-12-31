"""Geofabrik's published checksum and extract downloads: retries, stale .part cleanup, and MD5 verification."""

import hashlib
import subprocess

import pytest

from hiking_places import country_extract
from hiking_places.country_extract import download_region_extract, published_md5

MD5 = "0123456789abcdef0123456789abcdef"
URL = "https://download.geofabrik.de/europe/portugal/portugal-latest.osm.pbf"


class FlakyFetch:
    """Fails a given number of times, then answers."""

    def __init__(self, failures: int, answer: str):
        self.failures, self.answer, self.urls = failures, answer, []

    def __call__(self, url: str) -> str:
        self.urls.append(url)
        if len(self.urls) <= self.failures:
            raise subprocess.CalledProcessError(7, ["curl", url], stderr="curl: (7) Network is unreachable")
        return self.answer


def test_a_checksum_fetch_that_fails_twice_is_retried_with_a_longer_wait_each_time():
    fetch, waits = FlakyFetch(failures=2, answer=f"{MD5}  portugal-latest.osm.pbf\n"), []

    assert published_md5(URL, fetch_text=fetch, sleep=waits.append) == MD5
    assert fetch.urls == [f"{URL}.md5"] * 3
    assert waits == [5, 10]


def test_a_checksum_fetch_that_fails_three_times_stops_the_run():
    with pytest.raises(subprocess.CalledProcessError):
        published_md5(URL, fetch_text=FlakyFetch(failures=3, answer=""), sleep=lambda _: None)


def test_the_checksum_is_read_with_curl(tmp_path):
    (tmp_path / "extract.osm.pbf.md5").write_text(f"{MD5}  extract.osm.pbf\n")

    assert published_md5(f"file://{tmp_path}/extract.osm.pbf") == MD5


def test_download_region_extract_unlinks_stale_part_and_verifies_md5_before_replacing(tmp_path, monkeypatch):
    source = tmp_path / "server" / "portugal-latest.osm.pbf"
    source.parent.mkdir()
    fresh_bytes = b"fresh-geofabrik-extract"
    source.write_bytes(fresh_bytes)
    fresh_md5 = hashlib.md5(fresh_bytes).hexdigest()
    (tmp_path / "server" / "portugal-latest.osm.pbf.md5").write_text(f"{fresh_md5}  portugal-latest.osm.pbf\n")

    cache = tmp_path / "cache"
    target = cache / "osm" / "portugal-latest.osm.pbf"
    target.parent.mkdir(parents=True)
    partial = target.with_suffix(".pbf.part")
    partial.write_bytes(b"stale-part-from-interrupted-download")

    monkeypatch.setattr(country_extract, "extract_url", lambda region: f"file://{source}")
    monkeypatch.setattr(country_extract, "_osm_data_time", lambda path: "2026-12-30T00:00:00Z")

    extract = download_region_extract("europe/portugal", cache_dir=cache)

    assert extract.path == target
    assert target.read_bytes() == fresh_bytes
    assert not partial.exists()


def test_download_region_extract_on_md5_mismatch_leaves_existing_target_untouched_and_removes_part(
    tmp_path, monkeypatch
):
    source = tmp_path / "server" / "portugal-latest.osm.pbf"
    source.parent.mkdir()
    source.write_bytes(b"corrupted-extract")
    (tmp_path / "server" / "portugal-latest.osm.pbf.md5").write_text(f"{MD5}  portugal-latest.osm.pbf\n")

    cache = tmp_path / "cache"
    target = cache / "osm" / "portugal-latest.osm.pbf"
    target.parent.mkdir(parents=True)
    target.write_bytes(b"previous-good-extract")
    partial = target.with_suffix(".pbf.part")

    monkeypatch.setattr(country_extract, "extract_url", lambda region: f"file://{source}")

    with pytest.raises(RuntimeError, match="doesn't match its published MD5"):
        download_region_extract("europe/portugal", cache_dir=cache)

    assert target.read_bytes() == b"previous-good-extract"
    assert not partial.exists()
