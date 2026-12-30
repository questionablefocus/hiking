"""Geofabrik's published checksum is fetched with curl and retried, since a runner's first connection attempt can
fail ("Network is unreachable") when a second one wouldn't."""

import subprocess

import pytest

from hiking_places.country_extract import published_md5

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
