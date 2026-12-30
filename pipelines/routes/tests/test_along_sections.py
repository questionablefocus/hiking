"""A long route's line in sections along it, so a places lookup near one night's stop reads only a few kilometres.

Test Way is 700 m long, so these tests shrink the sections to 200 m and "long" to anything over 300 m.
"""

import json

import pytest

from hiking_routes import along_sections

from .dem_fixtures import write_dem
from .run_fixtures import build_test_run, osm_for_test_way
from .test_publish import FakeCloudflare, publish

ROUTE_PREFIX = "routes/osm-relation-1/"


@pytest.fixture
def sampler(tmp_path):
    return write_dem(tmp_path / "dem.tif", lambda lons: 100 + 10_000 * lons)


@pytest.fixture
def short_sections(monkeypatch):
    monkeypatch.setattr(along_sections, "SECTION_LENGTH_M", 200)
    monkeypatch.setattr(along_sections, "LONG_ROUTE_M", 300)


def sections_of(output, prefix: str) -> list[dict]:
    keys = sorted(
        (obj.key for obj in output.objects if obj.key.startswith(f"{prefix}along/")),
        key=lambda key: int(key.rsplit("/", 1)[1].removesuffix(".json")),
    )
    bodies = {obj.key: obj.body for obj in output.objects}
    return [json.loads(bodies[key]) for key in keys]


def test_a_long_routes_line_comes_in_sections_that_cover_it_end_to_end(tmp_path, sampler, short_sections):
    output, _ = build_test_run(osm_for_test_way(), tmp_path, sampler)
    route = next(row for row in output.rows if row.kind == "route")

    sections = sections_of(output, ROUTE_PREFIX)

    spans = [(section["from_m"], section["to_m"]) for section in sections]
    assert spans == [(0, 200), (200, 400), (400, 600), (600, 800)]
    for section in sections:
        along = [distance for piece in section["pieces"] for distance in piece["along_m"]]
        assert along == sorted(along)
        assert along[0] <= section["from_m"] and along[-1] >= min(section["to_m"], route.distance_m - 1)
        assert all(len(piece["points"]) == len(piece["along_m"]) for piece in section["pieces"])
    assert sections[-1]["pieces"][-1]["along_m"][-1] == pytest.approx(route.distance_m, abs=1)


def test_a_route_up_to_the_long_route_length_has_no_sections(tmp_path, sampler):
    output, _ = build_test_run(osm_for_test_way(), tmp_path, sampler)

    assert not any("/along/" in obj.key for obj in output.objects)


def test_sections_a_route_no_longer_has_are_deleted(monkeypatch, tmp_path, sampler, short_sections):
    cloudflare = FakeCloudflare()
    monkeypatch.setattr("hiking_routes.publish._wrangler", cloudflare.wrangler)
    publish(cloudflare, tmp_path, sampler, osm_for_test_way())
    assert f"{ROUTE_PREFIX}along/3.json" in cloudflare.bucket
    shorter = osm_for_test_way()
    members, tags = shorter.relations[1]
    shorter.relations[1] = ([member for member in members if member[1] != 3], tags)  # without its eastern stage

    publish(cloudflare, tmp_path, sampler, shorter, imported_at="2027-01-04T12:00:00Z")

    assert f"{ROUTE_PREFIX}along/1.json" in cloudflare.bucket
    assert f"{ROUTE_PREFIX}along/2.json" not in cloudflare.bucket
    assert f"{ROUTE_PREFIX}along/3.json" not in cloudflare.bucket
    assert not any(key.startswith("routes/osm-relation-3/") for key in cloudflare.bucket)
