"""Countries beyond the UK: their categories, their regional extracts, and which country owns a border place."""

import shutil
from pathlib import Path

import pytest

from hiking_places import cli
from hiking_places.countries import COUNTRIES, PLACES_TO_STAY_AND_WATER, Country
from hiking_places.country_extract import RegionExtract, filter_to_places_and_boundary
from hiking_places.extract import extract_places
from tests.osm_fixtures import COUNTRY_EAST, INSIDE_LAT, OsmFixture

SPAIN = Country("es", ("europe/spain/galicia", "europe/spain/asturias"), PLACES_TO_STAY_AND_WATER)


def test_new_countries_start_with_places_to_stay_and_water_only(tmp_path):
    osm = OsmFixture()
    osm.node(1, tourism="hostel", name="Albergue de Peregrinos")
    osm.node(2, amenity="drinking_water")
    osm.node(3, amenity="cafe", name="Bar Central")

    places = extract_places([osm.write(tmp_path / "galicia.osm")], SPAIN)

    assert {place.id: place.category for place in places} == {"osm:node:1": "hostel", "osm:node:2": "water"}
    assert {place.country for place in places} == {"es"}


def test_a_place_in_two_regions_extracts_is_read_once_and_regions_without_a_boundary_are_kept_whole(tmp_path):
    galicia, asturias = OsmFixture(), OsmFixture()
    for region in (galicia, asturias):
        region.node(1, tourism="hostel", name="Albergue on the border")
    asturias.node(2, lon=COUNTRY_EAST + 5, lat=INSIDE_LAT, tourism="hostel", name="Albergue far east")

    places = extract_places([galicia.write(tmp_path / "galicia.osm"), asturias.write(tmp_path / "asturias.osm")], SPAIN)

    assert [place.id for place in places] == ["osm:node:1", "osm:node:2"]


def test_a_place_in_two_countries_extracts_belongs_to_the_first_country(tmp_path, monkeypatch):
    uk, spain = OsmFixture(), OsmFixture()
    uk.country_boundary("GB")
    for country in (uk, spain):
        country.node(1, tourism="hostel", name="Border hostel")
    files = {"europe/united-kingdom": uk.write(tmp_path / "uk.osm")}
    files |= {region: spain.write(tmp_path / f"{region.rsplit('/')[-1]}.osm") for region in SPAIN.geofabrik_regions}
    monkeypatch.setattr(cli, "download_region_extract", lambda region: RegionExtract(files[region], region, None))
    monkeypatch.setattr(cli, "filter_to_places_and_boundary", lambda extract, country: Path(extract.path))

    places, _ = cli.extract_countries([COUNTRIES["gb"], SPAIN])

    assert [(place.id, place.country) for place in places] == [("osm:node:1", "gb")]


@pytest.mark.parametrize(
    ("codes", "expected"),
    [
        (["gb"], "geofabrik:europe/united-kingdom"),
        (
            ["gb", "fr"],
            "geofabrik:europe/united-kingdom + geofabrik:europe/france/aquitaine + geofabrik:europe/france/rhone-alpes",
        ),
    ],
)
def test_a_run_records_every_extract_it_reads_as_its_source(codes, expected):
    assert cli.run_source([COUNTRIES[code] for code in codes]) == expected


@pytest.mark.skipif(shutil.which("osmium") is None, reason="osmium CLI is not installed")
def test_osmium_filter_and_extract_keeps_only_matching_places_inside_the_country_boundary(tmp_path):
    osm = OsmFixture()
    osm.country_boundary("GB")
    osm.node(1, amenity="pub", name="Inside Pub")
    osm.node(2, lon=COUNTRY_EAST + 1.0, lat=INSIDE_LAT, amenity="pub", name="Outside Pub")
    osm.node(3, highway="bus_stop", name="Not A Place")
    raw_path = osm.write(tmp_path / "gb-latest.osm")
    extract = RegionExtract(raw_path, "geofabrik:europe/united-kingdom", None)

    filtered = filter_to_places_and_boundary(extract, COUNTRIES["gb"], cache_dir=tmp_path)
    places = extract_places([filtered], COUNTRIES["gb"])

    assert [(place.id, place.category, place.name) for place in places] == [("osm:node:1", "pub", "Inside Pub")]
