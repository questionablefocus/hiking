"""Which OSM objects become places, and in which category (PLAN.md 1.5)."""

import pytest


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
