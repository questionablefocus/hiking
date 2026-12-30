"""Which OSM objects become places, and in which category (PLAN.md 1.5)."""

import pytest

from hiking_places.countries import US_TRAILS_CATEGORIES, Country
from hiking_places.extract import extract_places
from tests.osm_fixtures import OsmFixture


@pytest.mark.parametrize(
    ("tags", "category"),
    [
        ({"tourism": "camp_site"}, "campsite"),
        ({"tourism": "wilderness_hut"}, "bothy"),
        ({"amenity": "shelter", "shelter_type": "basic_hut"}, "bothy"),
        ({"tourism": "alpine_hut"}, "hut"),
        ({"tourism": "hostel"}, "hostel"),
        ({"tourism": "guest_house"}, "guesthouse"),
        ({"tourism": "hotel"}, "hotel"),
        ({"amenity": "drinking_water"}, "water"),
        ({"natural": "spring"}, "water"),
        ({"shop": "convenience"}, "shop"),
        ({"shop": "supermarket"}, "shop"),
        ({"amenity": "pub"}, "pub"),
        ({"amenity": "cafe"}, "cafe"),
        ({"railway": "station"}, "station"),
        ({"railway": "halt"}, "station"),
        ({"public_transport": "station", "train": "yes"}, "station"),
    ],
)
def test_places_are_categorised_from_their_osm_tags(osm, extract, tags, category):
    osm.node(10, **tags)

    assert extract()["osm:node:10"].category == category


@pytest.mark.parametrize(
    "tags",
    [
        {"tourism": "camp_pitch"},
        {"amenity": "shelter", "shelter_type": "picnic_shelter"},
        {"highway": "bus_stop"},
        {"public_transport": "station", "bus": "yes"},
        {"shop": "clothes"},
        {"amenity": "bench"},
    ],
)
def test_pitches_bus_stops_and_unrelated_objects_are_left_out(osm, extract, tags):
    osm.node(10, **tags)

    assert extract() == {}


ALONG_US_TRAILS = Country("us", ("north-america/us/testshire",), US_TRAILS_CATEGORIES)


@pytest.mark.parametrize(
    ("tags", "category"),
    [
        ({"amenity": "shelter", "shelter_type": "lean_to", "name": "Springer Mountain Shelter"}, "shelter"),
        ({"amenity": "shelter", "name": "Cherry Gap Shelter"}, "shelter"),  # half the AT's say no shelter_type
        ({"amenity": "shelter", "shelter_type": "basic_hut"}, "bothy"),
        ({"amenity": "post_office"}, "post_office"),
        ({"amenity": "shelter", "shelter_type": "picnic_shelter"}, None),
        ({"amenity": "shelter", "shelter_type": "public_transport"}, None),
        ({"amenity": "shelter", "shelter_type": "pavilion"}, None),
        ({"amenity": "pub"}, None),
    ],
)
def test_along_the_us_trails_shelters_you_can_sleep_in_and_post_offices_are_places_too(tmp_path, tags, category):
    osm = OsmFixture()
    osm.node(10, **tags)

    places = extract_places([osm.write(tmp_path / "testshire.osm")], ALONG_US_TRAILS)

    assert [place.category for place in places] == ([category] if category else [])


@pytest.mark.parametrize("tags", [{"amenity": "shelter", "shelter_type": "lean_to"}, {"amenity": "post_office"}])
def test_the_uk_keeps_its_categories_without_the_us_trails_shelters_and_post_offices(osm, extract, tags):
    osm.node(10, **tags)

    assert extract() == {}
