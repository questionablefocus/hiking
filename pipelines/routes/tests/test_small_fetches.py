"""Small fetches (published checksums, whether a Copernicus tile exists) go through curl and are retried, since a
runner's first connection attempt can fail ("Network is unreachable") when a second one wouldn't."""

import subprocess

import pytest

from hiking_routes.dem import _remote_file_exists
from hiking_routes.download import read_published_md5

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


def test_a_copernicus_tile_the_bucket_refuses_is_sea_and_a_server_error_is_retried(monkeypatch):
    monkeypatch.setattr("hiking_routes.http_fetch.time.sleep", lambda _: None)
    statuses = iter([503, 200])

    assert _remote_file_exists("https://example.com/tile.tif", fetch_status=lambda url: 404) is False
    assert _remote_file_exists("https://example.com/tile.tif", fetch_status=lambda url: next(statuses)) is True
    with pytest.raises(RuntimeError, match="answered 400"):
        _remote_file_exists("https://example.com/tile.tif", fetch_status=lambda url: 400)
