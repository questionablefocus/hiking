"""Obvious duplicates (same category and name within about 300 m) become one place."""

from tests.osm_fixtures import INSIDE_LAT, INSIDE_LON, north_of


def test_the_same_campsite_drawn_twice_becomes_one_place(osm, extract):
    osm.closed_square(20, -0.501, 50.999, -0.499, 51.001, tourism="camp_site", name="Housedean Farm Campsite")
    osm.node(10, lat=north_of(INSIDE_LAT, 150), tourism="camp_site", name="Housedean Farm Campsite")

    assert list(extract()) == ["osm:way:20"]


def test_names_match_ignoring_case_and_spacing(osm, extract):
    osm.node(10, amenity="pub", name="The Red  Lion")
    osm.node(11, lat=north_of(INSIDE_LAT, 50), amenity="pub", name="the red lion")

    assert len(extract()) == 1


def test_the_merged_place_keeps_the_most_detail_from_each_copy(osm, extract):
    osm.node(10, tourism="hostel", name="YHA South Downs", phone="01234", fee="yes")
    osm.node(11, lat=north_of(INSIDE_LAT, 100), tourism="hostel", name="YHA South Downs", website="https://yha.example")

    [hostel] = extract().values()

    assert hostel.id == "osm:node:10"
    assert hostel.website == "https://yha.example"
    assert hostel.attributes == {"phone": "01234", "fee": "yes"}


def test_places_with_the_same_name_further_apart_are_kept(osm, extract):
    osm.node(10, tourism="hotel", name="Premier Inn")
    osm.node(11, lat=north_of(INSIDE_LAT, 500), tourism="hotel", name="Premier Inn")

    assert len(extract()) == 2


def test_same_named_shops_and_cafes_need_to_be_much_closer_to_count_as_duplicates(osm, extract):
    osm.node(10, shop="convenience", name="Co-op Food")
    osm.node(11, lat=north_of(INSIDE_LAT, 30), shop="convenience", name="Co-op Food")
    osm.node(20, lon=-0.4, amenity="cafe", name="Costa")
    osm.node(21, lon=-0.4, lat=north_of(INSIDE_LAT, 150), amenity="cafe", name="Costa")

    assert set(extract()) == {"osm:node:10", "osm:node:20", "osm:node:21"}


def test_different_categories_with_the_same_name_are_kept(osm, extract):
    osm.node(10, amenity="pub", name="The Station")
    osm.node(11, lon=INSIDE_LON, lat=north_of(INSIDE_LAT, 20), railway="station", name="The Station")

    assert len(extract()) == 2


def test_unnamed_places_are_never_merged(osm, extract):
    osm.node(10, amenity="drinking_water")
    osm.node(11, lat=north_of(INSIDE_LAT, 10), amenity="drinking_water")

    assert len(extract()) == 2
