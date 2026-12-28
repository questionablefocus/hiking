"""Which OSM objects count as which kind of place (PLAN 1.5)."""

import pytest

from hiking_spike.places_categories import categorise


@pytest.mark.parametrize(
    ("tags", "category"),
    [
        ({"tourism": "camp_site"}, "campsite"),
        ({"tourism": "wilderness_hut"}, "bothy"),
        ({"amenity": "shelter", "shelter_type": "basic_hut"}, "bothy"),
        ({"tourism": "guest_house"}, "guesthouse"),
        ({"amenity": "pub"}, "pub"),
        ({"natural": "spring"}, "water"),
        ({"railway": "halt"}, "station"),
        ({"highway": "bus_stop"}, "bus_stop"),
    ],
)
def test_places_are_categorised_from_their_tags(tags, category):
    assert categorise(tags) == category


def test_an_ordinary_picnic_shelter_is_not_a_place_to_stay():
    assert categorise({"amenity": "shelter", "shelter_type": "picnic_shelter"}) is None
