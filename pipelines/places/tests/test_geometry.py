"""Where a place is stored: points as they are, areas at their centroid, and only inside the country."""

import pytest

from hiking_places.extract import CountryBoundaryMissingError
from tests.osm_fixtures import COUNTRY_EAST, INSIDE_LAT, INSIDE_LON


def test_a_place_drawn_as_a_point_is_stored_at_that_point(osm, extract):
    osm.node(10, lon=-0.123456789, lat=51.0987654321, amenity="pub")

    pub = extract()["osm:node:10"]

    assert (pub.lon, pub.lat) == (-0.123457, 51.098765)
    assert (pub.source, pub.source_ref) == ("osm", "node:10")


def test_a_place_drawn_as_an_area_is_stored_at_its_centroid(osm, extract):
    osm.closed_square(20, -0.6, 50.9, -0.4, 51.1, tourism="camp_site", name="Field Campsite")

    campsite = extract()["osm:way:20"]

    assert campsite.lon == pytest.approx(-0.5)
    assert campsite.lat == pytest.approx(51.0)
    assert campsite.source_ref == "way:20"


def test_a_multipolygon_place_is_stored_at_its_centroid_with_a_relation_id(osm, extract):
    west_field = osm.closed_square(21, -0.7, 50.9, -0.6, 51.0)
    east_field = osm.closed_square(22, -0.4, 50.9, -0.3, 51.0)
    osm.relation(30, [("w", west_field, "outer"), ("w", east_field, "outer")], type="multipolygon", tourism="hotel")

    hotel = extract()["osm:relation:30"]

    assert hotel.lon == pytest.approx(-0.5)
    assert hotel.lat == pytest.approx(50.95)


def test_places_outside_the_country_boundary_are_dropped(osm, extract):
    osm.node(10, lon=INSIDE_LON, lat=INSIDE_LAT, amenity="cafe")
    osm.node(11, lon=COUNTRY_EAST + 0.01, lat=INSIDE_LAT, amenity="cafe")
    osm.closed_square(20, COUNTRY_EAST + 0.1, 50.9, COUNTRY_EAST + 0.2, 51.0, tourism="camp_site")

    assert set(extract()) == {"osm:node:10"}


def test_the_import_refuses_to_run_without_the_country_boundary(osm, extract):
    osm.relations.clear()
    osm.node(10, amenity="cafe")

    with pytest.raises(CountryBoundaryMissingError):
        extract()


def test_another_countrys_boundary_does_not_count(osm, extract):
    osm.relations[1][1]["ISO3166-1"] = "IE"
    osm.node(10, amenity="cafe")

    with pytest.raises(CountryBoundaryMissingError):
        extract()
