"""Step: UK-wide volumes for D1/R2 sizing.

- route relations by network, and how well every UK route stitches (a preview of the D3 quality report)
- route geometry and profile object sizes, raw and simplified
- real SQLite databases for places-gb and the UK route rows, measured on disk
"""

import gzip
import json
import sqlite3
import statistics
from collections import Counter, defaultdict
from collections.abc import Callable
from dataclasses import dataclass

from .artifacts import write_results
from .elevation import SAMPLE_SPACING_M
from .osm_model import OsmRouteData, load_route_data
from .paths import SEED_DIR, UK_ROUTE_RELATIONS_PBF, WORK_DIR
from .places import load_uk_places
from .seed import Climb, geometry_feature, route_id, route_row, simplify_pieces
from .stitching import collect_route_members, main_line_ways, stitch_route
from .timestamps import now_utc_iso

NETWORKS = ("iwn", "nwn", "rwn", "lwn")
ROUTE_RELATION_TYPES = ("route", "superroute")
PLACES_DB = WORK_DIR / "places-gb.sqlite"
ROUTES_DB = WORK_DIR / "core-routes-gb.sqlite"
# Elevation isn't computed UK-wide; these stand in for typical values so the rows have realistic widths.
PLACEHOLDER_CLIMB = Climb(ascent_m=1234, descent_m=1234, min_ele_m=12, max_ele_m=345)


@dataclass
class RouteStats:
    relation_id: int
    tags: dict[str, str]
    network: str
    length_m: float
    missing_gaps: int
    raw_vertices: int
    simplified_vertices: int
    raw_geojson_bytes: int
    simplified_geojson_bytes: int
    simplified_geojson_gzip_bytes: int
    profile_samples: int
    bbox: list[float]


def estimate_volumes() -> dict:
    data = load_route_data(UK_ROUTE_RELATIONS_PBF)
    # The tag filter also catches a few multipolygons and sites tagged route=hiking; they aren't routes.
    data.relations = {rid: r for rid, r in data.relations.items() if r.tags.get("type") in ROUTE_RELATION_TYPES}
    route_stats = stitch_every_route(data)
    results = {
        "route_relations": count_route_relations(data),
        "stitching_quality": by_network(route_stats, stitching_quality),
        "object_sizes": {
            "by_network": by_network(route_stats, object_sizes),
            "profile_bytes_per_sample": round(measured_profile_bytes_per_sample(), 1),
        },
        "databases": {
            "places_gb": measure_places_database(),
            "core_routes_gb": measure_routes_database(route_stats),
        },
    }
    write_results("volumes", results)
    relations = results["route_relations"]
    print(f"{relations['total']} route relations: {dict(list(relations['by_network'].items())[:5])}")
    return results


def network_of(tags: dict) -> str:
    network = tags.get("network", "")
    return network if network in NETWORKS else (f"other ({network})" if network else "none")


def count_route_relations(data: OsmRouteData) -> dict:
    by_network: Counter = Counter()
    by_type: Counter = Counter()
    by_route_value: Counter = Counter()
    by_network_and_type: dict[str, Counter] = defaultdict(Counter)
    for relation in data.relations.values():
        network, kind = network_of(relation.tags), relation.tags.get("type", "?")
        by_network[network] += 1
        by_type[kind] += 1
        by_route_value[relation.tags.get("route")] += 1
        by_network_and_type[network][kind] += 1
    return {
        "total": len(data.relations),
        "by_network": dict(by_network.most_common()),
        "by_type": dict(by_type.most_common()),
        "by_route_tag": dict(by_route_value.most_common()),
        "by_network_and_type": {network: dict(counts) for network, counts in by_network_and_type.items()},
    }


def stitch_every_route(data: OsmRouteData) -> list[RouteStats]:
    """Stitch every UK hiking route relation that has ways (graph strategy) and measure what it would store."""
    stats = []
    for relation in data.relations.values():
        ways = main_line_ways(collect_route_members(relation.id, data), data)
        if not ways:
            continue
        line = stitch_route(ways, start=ways[0].coords[0])
        if not line.pieces:
            continue
        raw = [piece.coords for piece in line.pieces]
        simplified = simplify_pieces(raw)
        raw_json = _compact_json(geometry_feature(route_id(relation.id), relation.tags.get("name"), 0, raw))
        simplified_json = _compact_json(
            geometry_feature(route_id(relation.id), relation.tags.get("name"), 0, simplified)
        )
        lons = [lon for piece in simplified for lon, _ in piece]
        lats = [lat for piece in simplified for _, lat in piece]
        stats.append(
            RouteStats(
                relation_id=relation.id,
                tags=relation.tags,
                network=network_of(relation.tags),
                length_m=line.length_m,
                missing_gaps=len(line.missing_gaps),
                raw_vertices=sum(len(p) for p in raw),
                simplified_vertices=sum(len(p) for p in simplified),
                raw_geojson_bytes=len(raw_json),
                simplified_geojson_bytes=len(simplified_json),
                simplified_geojson_gzip_bytes=len(gzip.compress(simplified_json.encode())),
                profile_samples=int(line.length_m // SAMPLE_SPACING_M) + len(raw),
                bbox=[min(lons), min(lats), max(lons), max(lats)],
            )
        )
    return stats


def _compact_json(payload) -> str:
    return json.dumps(payload, ensure_ascii=False, separators=(",", ":"))


def by_network(route_stats: list[RouteStats], summarise: Callable[[list[RouteStats]], dict]) -> dict:
    groups = {network: [r for r in route_stats if r.network == network] for network in NETWORKS}
    groups["all"] = route_stats
    return {network: summarise(routes) for network, routes in groups.items() if routes}


def _pct(routes: list[RouteStats], matches: Callable[[RouteStats], bool]) -> float:
    return round(100 * sum(1 for r in routes if matches(r)) / len(routes), 1)


def stitching_quality(routes: list[RouteStats]) -> dict:
    """How many routes stitch with no missing-data gaps (ferry crossings don't count as gaps)."""
    return {
        "stitched": len(routes),
        "no_missing_gaps_pct": _pct(routes, lambda r: r.missing_gaps == 0),
        "one_to_four_missing_gaps_pct": _pct(routes, lambda r: 1 <= r.missing_gaps <= 4),
        "five_or_more_missing_gaps_pct": _pct(routes, lambda r: r.missing_gaps >= 5),
        "median_length_km": round(statistics.median(r.length_m for r in routes) / 1000, 1),
        "total_length_km": round(sum(r.length_m for r in routes) / 1000),
    }


def object_sizes(routes: list[RouteStats]) -> dict:
    """Sizes of the R2 objects per route: geometry GeoJSON (raw and 10 m simplified) and a 25 m elevation profile."""
    bytes_per_sample = measured_profile_bytes_per_sample()
    return {
        "routes": len(routes),
        "median_raw_vertices": int(statistics.median(r.raw_vertices for r in routes)),
        "median_simplified_vertices": int(statistics.median(r.simplified_vertices for r in routes)),
        "median_raw_geojson_kb": round(statistics.median(r.raw_geojson_bytes for r in routes) / 1024, 1),
        "median_simplified_geojson_kb": round(statistics.median(r.simplified_geojson_bytes for r in routes) / 1024, 1),
        "max_simplified_geojson_kb": round(max(r.simplified_geojson_bytes for r in routes) / 1024, 1),
        "total_raw_geojson_mb": round(sum(r.raw_geojson_bytes for r in routes) / 1024**2, 1),
        "total_simplified_geojson_mb": round(sum(r.simplified_geojson_bytes for r in routes) / 1024**2, 1),
        "total_simplified_geojson_gzip_mb": round(sum(r.simplified_geojson_gzip_bytes for r in routes) / 1024**2, 1),
        "median_profile_kb": round(statistics.median(r.profile_samples for r in routes) * bytes_per_sample / 1024, 1),
        "total_profile_mb": round(sum(r.profile_samples for r in routes) * bytes_per_sample / 1024**2, 1),
    }


def measured_profile_bytes_per_sample() -> float:
    """Bytes per sample in the seed profile JSON, measured on the pilot routes (run the seed step first)."""
    profiles = list((SEED_DIR / "r2").glob("routes/*/profile.json"))
    if not profiles:
        raise FileNotFoundError("No seed profiles found: run `uv run spike seed` before `volumes`.")
    total_samples = sum(len(json.loads(path.read_text())["distances_m"]) for path in profiles)
    return sum(path.stat().st_size for path in profiles) / total_samples


# --- Measured databases ----------------------------------------------------------------------------

PLACES_SCHEMA = """
CREATE TABLE places (
  id TEXT PRIMARY KEY,
  source TEXT NOT NULL,
  source_ref TEXT NOT NULL,
  category TEXT NOT NULL,
  name TEXT,
  lat REAL NOT NULL,
  lon REAL NOT NULL,
  attributes TEXT NOT NULL,
  imported_at TEXT NOT NULL,
  source_updated_at TEXT
) WITHOUT ROWID;
CREATE INDEX places_category_lat_lon ON places (category, lat, lon);
"""

ROUTES_SCHEMA = """
CREATE TABLE routes (
  id TEXT PRIMARY KEY, source TEXT NOT NULL, source_ref TEXT NOT NULL, slug TEXT NOT NULL UNIQUE,
  countries TEXT NOT NULL,
  name TEXT, ref TEXT, network TEXT, operator TEXT, website TEXT, waymark TEXT,
  distance_m INTEGER, ascent_m INTEGER, descent_m INTEGER, min_ele_m INTEGER, max_ele_m INTEGER,
  roundtrip INTEGER, sac_scale_max TEXT,
  min_lon REAL, min_lat REAL, max_lon REAL, max_lat REAL,
  parent_id TEXT, geometry_key TEXT, profile_key TEXT, imported_at TEXT, source_updated_at TEXT
) WITHOUT ROWID;
CREATE INDEX routes_bbox ON routes (min_lon, max_lon, min_lat, max_lat);
CREATE INDEX routes_parent ON routes (parent_id);
CREATE VIRTUAL TABLE routes_fts USING fts5(name, ref);
"""


def measure_places_database() -> dict:
    places = load_uk_places()
    imported_at = now_utc_iso()
    connection = _fresh_database(PLACES_DB, PLACES_SCHEMA)
    connection.executemany(
        "INSERT OR REPLACE INTO places VALUES (?,?,?,?,?,?,?,?,?,?)",
        (
            (
                p.id,
                p.source,
                p.source_ref,
                p.category,
                p.name,
                p.lat,
                p.lon,
                json.dumps(p.attributes, ensure_ascii=False),
                imported_at,
                p.source_updated_at,
            )
            for p in places
        ),
    )
    connection.commit()
    return _database_size(connection, PLACES_DB, len(places))


def measure_routes_database(route_stats: list[RouteStats]) -> dict:
    imported_at = now_utc_iso()
    rows = [
        route_row(
            relation_id=stats.relation_id,
            tags=stats.tags,
            slug=f"route-{stats.relation_id}",
            distance_m=round(stats.length_m),
            climb=PLACEHOLDER_CLIMB,
            sac_scale_max=None,
            bbox=stats.bbox,
            imported_at=imported_at,
            source_updated_at=imported_at,
        )
        for stats in route_stats
    ]
    connection = _fresh_database(ROUTES_DB, ROUTES_SCHEMA)
    columns = list(rows[0])
    connection.executemany(
        f"INSERT INTO routes ({', '.join(columns)}) VALUES ({', '.join(':' + c for c in columns)})",
        ({**row, "countries": json.dumps(row["countries"])} for row in rows),
    )
    connection.executemany("INSERT INTO routes_fts VALUES (:name, :ref)", rows)
    connection.commit()
    return _database_size(connection, ROUTES_DB, len(rows))


def _fresh_database(path, schema: str) -> sqlite3.Connection:
    path.unlink(missing_ok=True)
    connection = sqlite3.connect(path)
    connection.executescript(schema)
    return connection


def _database_size(connection: sqlite3.Connection, path, rows: int) -> dict:
    connection.execute("VACUUM")
    connection.close()
    size = path.stat().st_size
    return {"rows": rows, "size_mb": round(size / 1024**2, 1), "bytes_per_row": round(size / rows) if rows else None}
