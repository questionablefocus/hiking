"""Downloads and small HTTP fetches: checksum retries, Copernicus sea-tile caching, and MD5 verification."""

import hashlib
import subprocess
from pathlib import Path

import pytest

from hiking_routes import dem
from hiking_routes.download import download_verified, read_published_md5

MD5 = "0123456789abcdef0123456789abcdef"
URL = "https://download.geofabrik.de/europe/portugal/portugal-latest.osm.pbf"


def unreachable(url: str) -> subprocess.CalledProcessError:
    return subprocess.CalledProcessError(7, ["curl", url], stderr="curl: (7) Network is unreachable")


class FlakyFetch:
    """Fails a given number of times, then answers."""

    def __init__(self, failures: int, answer):
        self.failures, self.answer, self.urls = failures, answer, []

    def __call__(self, url: str):
        self.urls.append(url)
        if len(self.urls) <= self.failures:
            raise unreachable(url)
        return self.answer


def test_a_checksum_fetch_that_fails_twice_is_retried_with_a_longer_wait_each_time():
    fetch, waits = FlakyFetch(failures=2, answer=f"{MD5}  portugal-latest.osm.pbf\n"), []

    assert read_published_md5(URL, fetch_text=fetch, sleep=waits.append) == MD5
    assert fetch.urls == [f"{URL}.md5"] * 3
    assert waits == [5, 10]


def test_a_checksum_fetch_that_fails_three_times_stops_the_run():
    with pytest.raises(subprocess.CalledProcessError):
        read_published_md5(URL, fetch_text=FlakyFetch(failures=3, answer=""), sleep=lambda _: None)


def test_the_checksum_is_read_with_curl(tmp_path):
    (tmp_path / "extract.osm.pbf.md5").write_text(f"{MD5}  extract.osm.pbf\n")

    assert read_published_md5(f"file://{tmp_path}/extract.osm.pbf") == MD5


def test_copernicus_download_skips_sea_tiles_retries_server_errors_and_fails_on_client_errors(tmp_path, monkeypatch):
    statuses_by_tile = {
        "sea_tile": iter([404]),
        "flaky_tile": iter([503, 200]),
        "bad_tile": iter([400]),
    }
    checked_urls: list[str] = []

    def fake_status(url: str) -> int:
        checked_urls.append(url)
        tile_name = url.rsplit("/", 1)[-1].removesuffix(".tif")
        return next(statuses_by_tile[tile_name])

    def fake_download(url: str, target: Path) -> Path:
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(b"tile-bytes")
        return target

    monkeypatch.setattr(dem, "curl_status", fake_status)
    monkeypatch.setattr(dem, "download", fake_download)
    monkeypatch.setattr("hiking_routes.http_fetch.time.sleep", lambda _: None)

    tiles = dem.download_copernicus_tiles(["sea_tile", "flaky_tile"], tmp_path)

    assert [tile.name for tile in tiles] == ["flaky_tile.tif"]
    assert "sea_tile" in (tmp_path / dem.SEA_TILES_FILE).read_text().split()

    # A second run remembers sea_tile without querying the bucket again.
    checked_urls.clear()
    tiles_again = dem.download_copernicus_tiles(["sea_tile", "flaky_tile"], tmp_path)
    assert [tile.name for tile in tiles_again] == ["flaky_tile.tif"]
    assert checked_urls == []

    with pytest.raises(RuntimeError, match="answered 400"):
        dem.download_copernicus_tiles(["bad_tile"], tmp_path)


def test_download_verified_unlinks_stale_part_and_replaces_target_only_after_md5_matches(tmp_path):
    source = tmp_path / "server" / "extract.osm.pbf"
    source.parent.mkdir()
    fresh_bytes = b"fresh-osm-extract-payload"
    source.write_bytes(fresh_bytes)
    fresh_md5 = hashlib.md5(fresh_bytes).hexdigest()
    (tmp_path / "server" / "extract.osm.pbf.md5").write_text(f"{fresh_md5}  extract.osm.pbf\n")

    target = tmp_path / "cache" / "extract.osm.pbf"
    target.parent.mkdir()
    partial = target.with_suffix(".pbf.part")
    partial.write_bytes(b"stale-leftover-bytes-longer-than-fresh-extract-payload")

    downloaded = download_verified(f"file://{source}", target)

    assert downloaded == target
    assert target.read_bytes() == fresh_bytes
    assert not partial.exists()


def test_download_verified_on_md5_mismatch_leaves_existing_target_untouched_and_removes_part(tmp_path):
    source = tmp_path / "server" / "extract.osm.pbf"
    source.parent.mkdir()
    source.write_bytes(b"corrupted-payload")
    (tmp_path / "server" / "extract.osm.pbf.md5").write_text(f"{MD5}  extract.osm.pbf\n")

    target = tmp_path / "cache" / "extract.osm.pbf"
    target.parent.mkdir()
    target.write_bytes(b"previous-good-extract")
    partial = target.with_suffix(".pbf.part")

    with pytest.raises(RuntimeError, match="doesn't match its published md5"):
        download_verified(f"file://{source}", target)

    assert target.read_bytes() == b"previous-good-extract"
    assert not partial.exists()
