"""Step: seed data for the app track, in the PLAN 1.7 schemas. Format documented in output/seed/README.md."""

import json
from dataclasses import dataclass

import shapely

from .artifacts import read_profile, read_results, read_stitched_pieces
from .config import load_pilot_routes
from .elevation import RECOMMENDED_DEM, RECOMMENDED_SMOOTHING
from .geo import to_bng, to_lonlat
from .osm_model import LonLat
from .paths import SEED_DIR
from .timestamps import now_utc_iso

GEOMETRY_TOLERANCE_M = 10.0
COORDINATE_DECIMALS = 5  # about 1 m
R2_DIR = SEED_DIR / "r2"  # files laid out by their R2 object key, so they can be uploaded as they are


def route_id(relation_id: int) -> str:
    return f"osm:relation:{relation_id}"


def object_key_prefix(relation_id: int) -> str:
    return f"routes/osm-relation-{relation_id}"


@dataclass(frozen=True)
class Climb:
    ascent_m: int
    descent_m: int
    min_ele_m: int
    max_ele_m: int


def route_row(
    *,
    relation_id: int,
    tags: dict[str, str],
    slug: str,
    distance_m: int,
    climb: Climb,
    sac_scale_max: str | None,
    bbox: list[float],
    imported_at: str,
    source_updated_at: str | None,
) -> dict:
    """One core.routes row (PLAN 1.7) for a whole route relation."""
    min_lon, min_lat, max_lon, max_lat = bbox
    prefix = object_key_prefix(relation_id)
    return {
        "id": route_id(relation_id),
        "source": "osm",
        "source_ref": f"relation/{relation_id}",
        "slug": slug,
        "countries": ["gb"],
        "name": tags.get("name"),
        "ref": tags.get("ref"),
        "network": tags.get("network"),
        "operator": tags.get("operator"),
        "website": tags.get("website"),
        "waymark": tags.get("osmc:symbol"),
        "distance_m": distance_m,
        "ascent_m": climb.ascent_m,
        "descent_m": climb.descent_m,
        "min_ele_m": climb.min_ele_m,
        "max_ele_m": climb.max_ele_m,
        "roundtrip": tags.get("roundtrip") == "yes",
        "sac_scale_max": sac_scale_max,
        "min_lon": min_lon,
        "min_lat": min_lat,
        "max_lon": max_lon,
        "max_lat": max_lat,
        "parent_id": None,
        "geometry_key": f"{prefix}/geometry.geojson",
        "profile_key": f"{prefix}/profile.json",
        "imported_at": imported_at,
        "source_updated_at": source_updated_at,
    }


def simplify_pieces(pieces: list[list[LonLat]], tolerance_m: float = GEOMETRY_TOLERANCE_M) -> list[list[list[float]]]:
    simplified = []
    for piece in pieces:
        line = shapely.simplify(shapely.LineString(to_bng(piece)), tolerance_m, preserve_topology=False)
        simplified.append(
            [[round(lon, COORDINATE_DECIMALS), round(lat, COORDINATE_DECIMALS)] for lon, lat in to_lonlat(line.coords)]
        )
    return simplified


def geometry_feature(feature_id: str, name: str | None, distance_m: int, coordinates) -> dict:
    return {
        "type": "Feature",
        "id": feature_id,
        "properties": {"name": name, "distance_m": distance_m},
        "geometry": {"type": "MultiLineString", "coordinates": coordinates},
    }


def route_profile(slug: str) -> dict:
    """Copernicus heights every 25 m, unsmoothed: ascent is totalled with a 3 m threshold, not by smoothing heights."""
    profile = read_profile(slug, RECOMMENDED_DEM.name)
    return {
        "dem": RECOMMENDED_DEM.name,
        "ascent_method": f"hysteresis, {RECOMMENDED_SMOOTHING.threshold_m:g} m threshold",
        "distances_m": [round(d) for d in profile["distances_m"]],
        "elevations_m": [round(float(h), 1) for h in profile["elevations_m"]],
        "piece_starts": profile["piece_starts"],
    }


def write_seed_data() -> None:
    imported_at = now_utc_iso()
    route_results = {result["slug"]: result for result in read_results("routes")}
    elevation_results = {result["slug"]: result for result in read_results("elevation")}

    rows = []
    for route in load_pilot_routes():
        result = route_results[route.slug]
        totals = elevation_results[route.slug]["dems"][RECOMMENDED_DEM.name]["methods"][RECOMMENDED_SMOOTHING.name]
        row = route_row(
            relation_id=result["relation_id"],
            tags={"name": route.name, **result["tags"]},
            slug=route.slug,
            distance_m=result["chosen"]["walking_m"],
            climb=Climb(totals["ascent_m"], totals["descent_m"], round(totals["min_m"]), round(totals["max_m"])),
            sac_scale_max=result["sac_scale_max"],
            bbox=result["bbox"],
            imported_at=imported_at,
            source_updated_at=result["source_updated_at"],
        )
        rows.append(row)
        coordinates = simplify_pieces(read_stitched_pieces(route.slug))
        _write_compact_json(
            R2_DIR / row["geometry_key"], geometry_feature(row["id"], row["name"], row["distance_m"], coordinates)
        )
        _write_compact_json(R2_DIR / row["profile_key"], {"route_id": row["id"], **route_profile(route.slug)})
    (SEED_DIR / "routes.json").write_text(json.dumps(rows, indent=2, ensure_ascii=False) + "\n")
    print(f"wrote {len(rows)} routes to {SEED_DIR}")


def _write_compact_json(path, payload) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")))
