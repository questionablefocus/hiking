"""A country scoped to trail corridors (the USA's long trails): only the places near the trails are imported."""

from pathlib import Path

import pytest

from hiking_places import cli
from hiking_places.corridor import Corridor
from hiking_places.countries import PLACES_TO_STAY_AND_WATER, Country
from hiking_places.country_extract import RegionExtract
from hiking_places.extract import extract_places
from tests.osm_fixtures import INSIDE_LAT, OsmFixture, north_of

TRAIL_ID = 50
TRAILS = Corridor(relation_ids=(TRAIL_ID,), radius_m=5_000, radius_m_by_category={"shop": 20_000})
ALONG_THE_TRAIL = Country("us", ("north-america/us/testshire",), PLACES_TO_STAY_AND_WATER | {"shop"}, TRAILS)


def trail_across(osm: OsmFixture, west: float, east: float, way_id: int = 60) -> None:
    """A trail along the fixture's line of latitude, as a section relation inside the trail's relation (like the
    PCT's California Section A inside the Pacific Crest Trail)."""
    osm.node(way_id * 10, west, INSIDE_LAT)
    osm.node(way_id * 10 + 1, east, INSIDE_LAT)
    osm.way(way_id, [way_id * 10, way_id * 10 + 1], highway="path")
    osm.relation(way_id + 1, [("w", way_id, "")], type="route", route="hiking", name="Section")
    osm.relation(TRAIL_ID, [("r", way_id + 1, "")], type="superroute", route="hiking", name="Test Trail")


def place_ids(osm: OsmFixture, tmp_path: Path) -> list[str]:
    path = osm.write(tmp_path / "testshire.osm")
    return [place.id for place in extract_places([path], ALONG_THE_TRAIL, [path])]


def test_only_places_within_the_corridor_of_a_trail_are_kept(tmp_path):
    osm = OsmFixture()
    trail_across(osm, -0.9, -0.1)
    osm.node(1, -0.5, north_of(INSIDE_LAT, 3_000), tourism="camp_site", name="Near the trail")
    osm.node(2, -0.5, north_of(INSIDE_LAT, 8_000), tourism="camp_site", name="Too far off")
    osm.node(3, -0.5, north_of(INSIDE_LAT, -4_500), natural="spring")

    assert place_ids(osm, tmp_path) == ["osm:node:1", "osm:node:3"]


def test_a_category_with_its_own_radius_reaches_further_off_the_trail(tmp_path):
    osm = OsmFixture()
    trail_across(osm, -0.9, -0.1)
    osm.node(1, -0.5, north_of(INSIDE_LAT, 15_000), shop="convenience", name="Resupply in town")
    osm.node(2, -0.5, north_of(INSIDE_LAT, 15_000), tourism="hotel", name="Hotel in town")
    osm.node(3, -0.5, north_of(INSIDE_LAT, 25_000), shop="supermarket", name="Beyond even resupply")

    assert place_ids(osm, tmp_path) == ["osm:node:1"]


def test_a_trail_crossing_from_one_states_extract_into_the_next_is_whole(tmp_path, monkeypatch):
    west_state, east_state = OsmFixture(), OsmFixture()
    trail_across(west_state, -0.9, -0.5, way_id=60)
    trail_across(east_state, -0.5, -0.1, way_id=70)
    west_state.node(1, -0.2, north_of(INSIDE_LAT, 1_000), tourism="camp_site", name="By the eastern half")
    two_states = Country("us", ("north-america/us/west", "north-america/us/east"), ALONG_THE_TRAIL.categories, TRAILS)
    files = {
        region: osm.write(tmp_path / f"{region.rsplit('/')[-1]}.osm")
        for region, osm in zip(two_states.geofabrik_regions, (west_state, east_state), strict=True)
    }
    monkeypatch.setattr(cli, "download_region_extract", lambda region: RegionExtract(files[region], region, None))
    monkeypatch.setattr(cli, "filter_to_places_and_boundary", lambda extract, country: extract.path)
    monkeypatch.setattr(cli, "cut_corridor_trails", lambda extract, corridor: extract.path)

    places, _ = cli.extract_countries([two_states])

    assert [place.id for place in places] == ["osm:node:1"]


def test_a_run_can_delete_each_extract_once_it_is_cut_down(tmp_path, monkeypatch):
    osm = OsmFixture()
    trail_across(osm, -0.9, -0.1)
    download = osm.write(tmp_path / "testshire.osm")
    kept_copy = osm.write(tmp_path / "testshire-cut.osm")
    monkeypatch.setattr(cli, "download_region_extract", lambda region: RegionExtract(download, region, None))
    monkeypatch.setattr(cli, "filter_to_places_and_boundary", lambda extract, country: kept_copy)
    monkeypatch.setattr(cli, "cut_corridor_trails", lambda extract, corridor: kept_copy)

    cli.extract_countries([ALONG_THE_TRAIL], delete_extracts=True)

    assert not download.exists()


def test_a_corridor_whose_trails_are_missing_from_the_extracts_stops_the_import(tmp_path):
    osm = OsmFixture()
    osm.node(1, tourism="camp_site", name="Somewhere")
    path = osm.write(tmp_path / "testshire.osm")

    with pytest.raises(LookupError):
        extract_places([path], ALONG_THE_TRAIL, [path])
