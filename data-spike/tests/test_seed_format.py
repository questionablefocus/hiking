"""The committed seed data matches the format documented in output/seed/README.md."""

import itertools
import json
import re
from pathlib import Path

import pytest

SEED_DIR = Path(__file__).resolve().parents[1] / "output" / "seed"
ISO_UTC = re.compile(r"^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$")
ROUTE_FIELDS = {
    "id",
    "source",
    "source_ref",
    "slug",
    "countries",
    "name",
    "ref",
    "network",
    "operator",
    "website",
    "waymark",
    "distance_m",
    "ascent_m",
    "descent_m",
    "min_ele_m",
    "max_ele_m",
    "roundtrip",
    "sac_scale_max",
    "min_lon",
    "min_lat",
    "max_lon",
    "max_lat",
    "parent_id",
    "geometry_key",
    "profile_key",
    "imported_at",
    "source_updated_at",
}
PLACE_FIELDS = {
    "id",
    "source",
    "source_ref",
    "category",
    "name",
    "lat",
    "lon",
    "attributes",
    "imported_at",
    "source_updated_at",
}
CATEGORIES = {
    "campsite",
    "bothy",
    "hut",
    "hostel",
    "guesthouse",
    "hotel",
    "water",
    "shop",
    "pub",
    "cafe",
    "station",
    "bus_stop",
}
UK_BOUNDS = {"lon": (-8.7, 1.8), "lat": (49.8, 60.9)}

pytestmark = pytest.mark.skipif(not (SEED_DIR / "routes.json").exists(), reason="seed data not generated")


def load(path: Path):
    return json.loads(path.read_text())


def routes():
    return load(SEED_DIR / "routes.json")


def test_there_is_one_route_row_per_pilot_route_with_every_schema_field():
    rows = routes()
    assert len(rows) == 9
    for row in rows:
        assert set(row) == ROUTE_FIELDS
        assert re.fullmatch(r"osm:relation:\d+", row["id"])
        assert row["source"] == "osm" and row["source_ref"] == f"relation/{row['id'].rsplit(':', 1)[1]}"
        assert row["countries"] == ["gb"]
        assert isinstance(row["distance_m"], int) and row["distance_m"] > 100_000
        assert 0 < row["ascent_m"] < 50_000 and 0 < row["descent_m"] < 50_000
        assert row["min_ele_m"] < row["max_ele_m"]
        assert UK_BOUNDS["lon"][0] < row["min_lon"] < row["max_lon"] < UK_BOUNDS["lon"][1]
        assert UK_BOUNDS["lat"][0] < row["min_lat"] < row["max_lat"] < UK_BOUNDS["lat"][1]
        assert ISO_UTC.match(row["imported_at"]) and ISO_UTC.match(row["source_updated_at"])


@pytest.mark.parametrize("row", routes() if (SEED_DIR / "routes.json").exists() else [], ids=lambda row: row["slug"])
def test_each_route_has_a_geometry_and_profile_at_its_r2_keys(row):
    geometry = load(SEED_DIR / "r2" / row["geometry_key"])
    profile = load(SEED_DIR / "r2" / row["profile_key"])

    assert geometry["type"] == "Feature" and geometry["id"] == row["id"]
    assert geometry["geometry"]["type"] == "MultiLineString"
    for piece in geometry["geometry"]["coordinates"]:
        assert len(piece) >= 2
        for lon, lat in piece:
            assert row["min_lon"] - 0.001 <= lon <= row["max_lon"] + 0.001
            assert row["min_lat"] - 0.001 <= lat <= row["max_lat"] + 0.001

    assert profile["route_id"] == row["id"]
    distances, elevations = profile["distances_m"], profile["elevations_m"]
    assert len(distances) == len(elevations) > 100
    assert distances[0] == 0 and all(b >= a for a, b in itertools.pairwise(distances))
    assert abs(distances[-1] - row["distance_m"]) <= 2
    assert min(elevations) >= row["min_ele_m"] - 1 and max(elevations) <= row["max_ele_m"] + 1
    assert all(0 < index < len(distances) for index in profile["piece_starts"])
    assert len(profile["piece_starts"]) == len(geometry["geometry"]["coordinates"]) - 1


def test_the_places_sample_uses_the_places_schema():
    places = load(SEED_DIR / "places-sample.json")
    assert len(places) > 500
    assert len({place["id"] for place in places}) == len(places)
    for place in places:
        assert set(place) == PLACE_FIELDS
        assert re.fullmatch(r"osm:(node|way|relation):\d+", place["id"])
        assert place["source_ref"] == place["id"].removeprefix("osm:")
        assert place["category"] in CATEGORIES
        assert UK_BOUNDS["lon"][0] < place["lon"] < UK_BOUNDS["lon"][1]
        assert UK_BOUNDS["lat"][0] < place["lat"] < UK_BOUNDS["lat"][1]
        assert isinstance(place["attributes"], dict)
        assert ISO_UTC.match(place["imported_at"]) and ISO_UTC.match(place["source_updated_at"])
