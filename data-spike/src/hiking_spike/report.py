"""Step: turn the JSON results into the markdown tables used in FINDINGS.md (output/report-tables.md)."""

import gzip
import json
import statistics

from .artifacts import read_results, read_stitched_pieces
from .config import load_published_figures
from .elevation import DEMS, RECOMMENDED_SMOOTHING, SMOOTHING_METHODS
from .geo import geodesic_length_m
from .paths import OUTPUT_DIR
from .places_categories import ALL_CATEGORIES, PLACES_TO_STAY
from .seed import R2_DIR, object_key_prefix, simplify_pieces

REPORT = OUTPUT_DIR / "report-tables.md"
COMPARISON_SMOOTHING = "moving average 75 m"  # shown next to the recommended method for contrast


def write_report() -> None:
    routes, elevation = read_results("routes"), read_results("elevation")
    places, volumes = read_results("places"), read_results("volumes")
    published = load_published_figures()
    sections = [
        ("Route identification", identification_table(routes)),
        ("Stitching", stitching_table(routes)),
        ("Variants and alternatives", variants_table(routes)),
        ("Elevation per route", elevation_table(elevation, published)),
        ("Ascent accuracy by DEM and smoothing", accuracy_table(elevation, published)),
        ("Places to stay within 1 / 2 / 5 km", places_to_stay_table(places)),
        ("Other points of interest within 2 km", other_places_table(places)),
        ("Pilot geometry and profile sizes", pilot_sizes_table(routes)),
        ("UK volumes", volumes_tables(volumes, places)),
    ]
    REPORT.write_text("\n\n".join(f"## {title}\n\n{body}" for title, body in sections) + "\n")
    print(f"wrote {REPORT}")


def _table(headers: list[str], rows: list[list]) -> str:
    lines = ["| " + " | ".join(headers) + " |", "|" + "|".join("---" for _ in headers) + "|"]
    lines += ["| " + " | ".join(str(cell) for cell in row) + " |" for row in rows]
    return "\n".join(lines)


def _pct(value: float | None) -> str:
    return "" if value is None else f"{value:+.1f}%"


def identification_table(routes) -> str:
    rows = []
    for r in routes:
        s = r["structure"]
        roles = ", ".join(f"`{role or '(empty)'}` {count}" for role, count in s["way_roles"].items())
        rows.append(
            [
                r["name"],
                f"[{r['relation_id']}](https://www.openstreetmap.org/relation/{r['relation_id']})",
                r["relation_type"],
                f"{s['stage_count']} stages" if s["stage_count"] else "single",
                r["tags"].get("network", ""),
                r["tags"].get("ref", ""),
                r["tags"].get("operator", ""),
                r["tags"].get("distance", ""),
                r["tags"].get("osmc:symbol", ""),
                s["unique_main_way_count"],
                roles,
            ]
        )
    return _table(
        [
            "Route",
            "Relation",
            "Type",
            "Structure",
            "network",
            "ref",
            "operator",
            "distance tag",
            "osmc:symbol",
            "Main ways",
            "Way roles",
        ],
        rows,
    )


def stitching_table(routes) -> str:
    rows = []
    for r in routes:
        for strategy, line in r["stitching"].items():
            chosen = "**yes**" if r["chosen"]["strategy"] == strategy else ""
            gaps = ", ".join(f"{size:,} m" for size in line["missing_gap_sizes_m"]) or "none"
            rows.append(
                [
                    r["name"] if strategy == "member-order" else "",
                    strategy,
                    chosen,
                    line["pieces"],
                    gaps,
                    f"{line['ferry_crossings']} ({line['ferry_km']} km)" if line["ferry_crossings"] else "",
                    line["walking_km"],
                    r["official_distance_km"],
                    _pct(line["difference_from_official_pct"]),
                ]
            )
    return _table(
        ["Route", "Strategy", "Chosen", "Pieces", "Missing-data gaps", "Ferries", "Walking km", "Official km", "Diff"],
        rows,
    )


def variants_table(routes) -> str:
    rows = []
    for r in routes:
        in_parent = set(r["structure"]["variant_relations_in_parent"])
        loose_ways = ", ".join(f"`{role}` {count}" for role, count in r["structure"]["variant_ways_by_role"].items())
        if loose_ways:
            rows.append([r["name"], "variant ways inside the route", loose_ways, "", "", ""])
        for v in r["variants"]:
            ends_off_main = "/".join(str(d) for d in v["ends_distance_from_main_line_m"])
            rows.append(
                [
                    r["name"],
                    f"[{v['relation_id']}](https://www.openstreetmap.org/relation/{v['relation_id']})",
                    v.get("name", ""),
                    v.get("network") or "",
                    "member of parent" if v["relation_id"] in in_parent else "separate relation",
                    f"{v['length_km']} km, ends {ends_off_main} m from main line",
                ]
            )
    return _table(["Route", "Relation", "Name", "network", "Linked how", "Length / joins main line"], rows)


def elevation_table(elevation, published) -> str:
    rows = []
    for r in elevation:
        reference = published[r["slug"]]["ascent_reference_m"]
        for dem in DEMS:
            methods = r["dems"][dem.name]["methods"]
            raw, recommended, average = (
                methods["raw"],
                methods[RECOMMENDED_SMOOTHING.name],
                methods[COMPARISON_SMOOTHING],
            )
            is_first_row = dem == DEMS[0]
            rows.append(
                [
                    r["name"] if is_first_row else "",
                    dem.label,
                    f"{raw['ascent_m']:,}",
                    f"**{recommended['ascent_m']:,}** / {recommended['descent_m']:,}",
                    f"{average['ascent_m']:,}",
                    f"{raw['min_m']:.0f} / {raw['max_m']:.0f}",
                    f"{reference:,}" if is_first_row else "",
                    _pct(100 * (recommended["ascent_m"] - reference) / reference),
                ]
            )
    return _table(
        [
            "Route",
            "DEM",
            "Ascent raw",
            f"Ascent / descent, {RECOMMENDED_SMOOTHING.name}",
            f"Ascent, {COMPARISON_SMOOTHING}",
            "Min / max",
            "LDWA ascent",
            f"Diff ({RECOMMENDED_SMOOTHING.name})",
        ],
        rows,
    )


def accuracy_table(elevation, published) -> str:
    official = {
        slug: figures["official_ascent_m"] for slug, figures in published.items() if "official_ascent_m" in figures
    }
    rows = []
    for dem in DEMS:
        for method in SMOOTHING_METHODS:
            errors, official_errors = [], []
            for r in elevation:
                ascent = r["dems"][dem.name]["methods"][method.name]["ascent_m"]
                reference = published[r["slug"]]["ascent_reference_m"]
                errors.append(100 * (ascent - reference) / reference)
                if r["slug"] in official:
                    official_errors.append(100 * (ascent - official[r["slug"]]) / official[r["slug"]])
            rows.append(
                [
                    dem.label,
                    method.name,
                    f"{statistics.mean(abs(e) for e in errors):.1f}%",
                    f"{statistics.median(abs(e) for e in errors):.1f}%",
                    _pct(statistics.mean(errors)),
                    f"{max(abs(e) for e in errors):.0f}%",
                    f"{statistics.mean(abs(e) for e in official_errors):.1f}%",
                ]
            )
    return _table(
        [
            "DEM",
            "Smoothing",
            f"Mean abs error vs LDWA ({len(elevation)} routes)",
            "Median abs error",
            "Mean signed error",
            "Worst route",
            f"Mean abs error vs official ({', '.join(sorted(official))})",
        ],
        rows,
    )


def places_to_stay_table(places) -> str:
    rows = []
    for slug, counts in places["routes"].items():
        cells = [slug]
        for category in PLACES_TO_STAY:
            cells.append(" / ".join(str(counts[f"within_{km}km"][category]) for km in (1, 2, 5)))
        cells.append(f"{counts['stays_with_website_within_2km_pct']}%")
        rows.append(cells)
    return _table(["Route", *PLACES_TO_STAY, "Stays with a website (2 km)"], rows)


def other_places_table(places) -> str:
    others = [c for c in ALL_CATEGORIES if c not in PLACES_TO_STAY]
    rows = [[slug, *[counts["within_2km"][c] for c in others]] for slug, counts in places["routes"].items()]
    return _table(["Route", *others], rows)


def pilot_sizes_table(routes) -> str:
    rows = []
    for r in routes:
        raw = read_stitched_pieces(r["slug"])
        simplified = simplify_pieces(raw)
        raw_length = sum(geodesic_length_m(piece) for piece in raw)
        simplified_length = sum(geodesic_length_m([tuple(c) for c in piece]) for piece in simplified)
        key_prefix = R2_DIR / object_key_prefix(r["relation_id"])
        geometry_bytes = (key_prefix / "geometry.geojson").read_bytes()
        profile_bytes = (key_prefix / "profile.json").read_bytes()
        rows.append(
            [
                r["name"],
                f"{sum(len(p) for p in raw):,}",
                f"{sum(len(p) for p in simplified):,}",
                f"{100 * (simplified_length - raw_length) / raw_length:+.2f}%",
                f"{len(json.dumps(raw, separators=(',', ':'))) / 1024:.0f}",
                f"{len(geometry_bytes) / 1024:.0f}",
                f"{len(gzip.compress(geometry_bytes)) / 1024:.0f}",
                f"{len(profile_bytes) / 1024:.0f}",
                f"{len(gzip.compress(profile_bytes)) / 1024:.0f}",
            ]
        )
    return _table(
        [
            "Route",
            "Vertices raw",
            "Vertices 10 m",
            "Length change",
            "Raw coords KB",
            "Geometry KB",
            "Geometry gzip KB",
            "Profile KB",
            "Profile gzip KB",
        ],
        rows,
    )


def volumes_tables(volumes, places) -> str:
    relations = volumes["route_relations"]
    network_rows = [
        [network, sum(types.values()), types.get("route", 0), types.get("superroute", 0)]
        for network, types in relations["by_network_and_type"].items()
        if sum(types.values()) >= 10
    ]
    quality_rows = [
        [
            n,
            q["stitched"],
            f"{q['no_missing_gaps_pct']}%",
            f"{q['one_to_four_missing_gaps_pct']}%",
            f"{q['five_or_more_missing_gaps_pct']}%",
            q["median_length_km"],
            f"{q['total_length_km']:,}",
        ]
        for n, q in volumes["stitching_quality"].items()
    ]
    sizes = volumes["object_sizes"]
    size_rows = [
        [
            n,
            s["median_raw_vertices"],
            s["median_simplified_vertices"],
            s["median_raw_geojson_kb"],
            s["median_simplified_geojson_kb"],
            s["max_simplified_geojson_kb"],
            s["total_raw_geojson_mb"],
            s["total_simplified_geojson_mb"],
            s["total_simplified_geojson_gzip_mb"],
            s["median_profile_kb"],
            s["total_profile_mb"],
        ]
        for n, s in sizes["by_network"].items()
    ]
    place_rows = [[c, f"{n:,}"] for c, n in places["uk_counts_by_category"].items()]
    databases = volumes["databases"]
    database_rows = [[name, f"{d['rows']:,}", d["size_mb"], d["bytes_per_row"]] for name, d in databases.items()]
    return "\n\n".join(
        [
            f"Hiking/foot route relations in the UK extract: **{relations['total']:,}** ({relations['by_type']}).",
            _table(["network", "Relations", "type=route", "type=superroute"], network_rows),
            "How well every UK route relation stitches (graph strategy, ferries allowed):",
            _table(
                ["network", "Stitched", "No missing gaps", "1-4 gaps", "5+ gaps", "Median km", "Total km"], quality_rows
            ),
            f"Object sizes (profile at 25 m, {sizes['profile_bytes_per_sample']} bytes per sample as JSON):",
            _table(
                [
                    "network",
                    "Median vertices raw",
                    "Median vertices 10 m",
                    "Median raw KB",
                    "Median 10 m KB",
                    "Max 10 m KB",
                    "Total raw MB",
                    "Total 10 m MB",
                    "Total 10 m gzip MB",
                    "Median profile KB",
                    "Total profiles MB",
                ],
                size_rows,
            ),
            "UK places by category (whole UK extract, including Northern Ireland):",
            _table(["Category", "Places"], place_rows),
            "Measured SQLite databases (same schema as PLAN 1.7, with indexes, after VACUUM):",
            _table(["Database", "Rows", "Size MB", "Bytes per row"], database_rows),
        ]
    )
