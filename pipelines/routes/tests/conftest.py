import pytest

from hiking_routes import overview

REAL_SHORTEST_LISTED_MAIN_ROUTE_M = overview.SHORTEST_LISTED_MAIN_ROUTE_M


@pytest.fixture(autouse=True)
def every_length_listed(monkeypatch):
    """The OSM fixtures' routes are a few hundred metres long, so the overview lists main routes of any length in
    tests; tests of the shortest listed length use `shortest_length_listed` to put the real one back."""
    monkeypatch.setattr(overview, "SHORTEST_LISTED_MAIN_ROUTE_M", 0)


@pytest.fixture
def shortest_length_listed(monkeypatch) -> float:
    monkeypatch.setattr(overview, "SHORTEST_LISTED_MAIN_ROUTE_M", REAL_SHORTEST_LISTED_MAIN_ROUTE_M)
    return REAL_SHORTEST_LISTED_MAIN_ROUTE_M
