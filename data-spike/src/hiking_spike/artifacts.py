"""Files one step writes and a later step reads, so every hand-off between steps lives in one place."""

import json

from .osm_model import LonLat
from .paths import PROFILES_DIR, RESULTS_DIR, STITCHED_ROUTES_DIR


def write_results(name: str, payload) -> None:
    """output/results/<name>.json: the raw findings of a step."""
    _write_json(RESULTS_DIR / f"{name}.json", payload, indent=2)


def read_results(name: str):
    return json.loads((RESULTS_DIR / f"{name}.json").read_text())


def write_stitched_pieces(slug: str, strategy: str, pieces: list[list[LonLat]]) -> None:
    """The chosen full-resolution route line, as a GeoJSON MultiLineString of walkable pieces."""
    feature = {
        "type": "Feature",
        "properties": {"slug": slug, "strategy": strategy},
        "geometry": {"type": "MultiLineString", "coordinates": pieces},
    }
    _write_json(STITCHED_ROUTES_DIR / f"{slug}.geojson", feature)


def read_stitched_pieces(slug: str) -> list[list[LonLat]]:
    feature = json.loads((STITCHED_ROUTES_DIR / f"{slug}.geojson").read_text())
    return [[tuple(coord) for coord in piece] for piece in feature["geometry"]["coordinates"]]


def write_profile(slug: str, dem_name: str, profile: dict) -> None:
    """Full-resolution elevation profile: distances_m, elevations_m and piece_starts."""
    _write_json(PROFILES_DIR / f"{slug}.{dem_name}.json", profile)


def read_profile(slug: str, dem_name: str) -> dict:
    return json.loads((PROFILES_DIR / f"{slug}.{dem_name}.json").read_text())


def _write_json(path, payload, indent: int | None = None) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, indent=indent, ensure_ascii=False))
