import pytest

from hiking_places.countries import COUNTRIES
from hiking_places.extract import extract_places
from tests.osm_fixtures import OsmFixture


@pytest.fixture
def osm():
    """An OSM fixture with the GB boundary already drawn. Tests add places to it."""
    fixture = OsmFixture()
    fixture.country_boundary("GB")
    return fixture


@pytest.fixture
def extract(osm, tmp_path):
    """Run the GB extraction over the `osm` fixture, returning the places by ID."""

    def run():
        places = extract_places([osm.write(tmp_path / "fixture.osm")], COUNTRIES["gb"])
        return {place.id: place for place in places}

    return run
