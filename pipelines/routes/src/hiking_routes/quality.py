"""The data quality report written by every run (Markdown, for the workflow summary and an artifact).

What's excluded, and what's imported with its problems visible:
- Excluded: relations in the config's exclusion list, relations with neither a name nor a ref, routes with no
  ways in the extract (nothing to join), and routes whose holes add up to more than their walked length.
- Imported and listed here: routes that don't join into one line (any hole), more than 5 pieces, holes over
  1 km, a walked distance more than 10% off the OSM distance tag, and names filled in from the ref or the
  parent route. The row's own piece_count, max_gap_m and distance_official_m let the app judge them too.
"""

from collections import Counter
from collections.abc import Iterable
from dataclasses import dataclass

from .config import Exclusion
from .route_rows import RouteRow

MAX_PIECES = 5
BIG_GAP_M = 1000
DISTANCE_TOLERANCE = 0.10
KINDS = ("route", "stage", "variant")


@dataclass(frozen=True)
class QualityInputs:
    rows: list[RouteRow]
    excluded: list[Exclusion]
    unnamed_relation_ids: set[int]  # rows whose name isn't their own OSM name
    grouping_report: str = ""  # route_grouping.py's sections


def quality_report(inputs: QualityInputs) -> str:
    rows = inputs.rows
    sections = [
        "# Routes import: data quality",
        _counts_table(rows),
        _excluded_section(inputs.excluded),
        _rows_section(
            "Not joined into one line",
            "Rows with at least one hole in the OSM data (ferries don't count).",
            [row for row in rows if row.max_gap_m > 0],
        ),
        _rows_section(f"More than {MAX_PIECES} pieces", "", [row for row in rows if row.piece_count > MAX_PIECES]),
        _rows_section(f"Holes over {BIG_GAP_M / 1000:g} km", "", [row for row in rows if row.max_gap_m > BIG_GAP_M]),
        _rows_section(
            f"Distance more than {DISTANCE_TOLERANCE:.0%} off the OSM distance tag", "", _distance_mismatches(rows)
        ),
        _rows_section(
            "Missing names",
            "Named from the ref, or from the route they belong to.",
            [row for row in rows if _relation_id(row) in inputs.unnamed_relation_ids],
        ),
        inputs.grouping_report,
    ]
    return "\n\n".join(section for section in sections if section) + "\n"


def _counts_table(rows: list[RouteRow]) -> str:
    """Rows by the network of the main route they belong to (a stage's own network tag is often lwn or missing)."""
    route_networks = {row.id: row.network or "none" for row in rows if row.kind == "route"}
    parents = {row.id: row.parent_id for row in rows}

    def main_route_id(row_id: str) -> str:  # through a stage a row is nested in (route_grouping.py)
        while parents.get(row_id):
            row_id = parents[row_id]
        return row_id

    counts = Counter((route_networks.get(main_route_id(row.id), "none"), row.kind) for row in rows)
    networks = sorted({network for network, _ in counts})
    header = "| Route network | " + " | ".join(f"{kind}s" for kind in KINDS) + " | All |"
    lines = [header, "|---|---|---|---|---|"]
    for network in networks:
        cells = [counts[(network, kind)] for kind in KINDS]
        lines.append(f"| {network} | " + " | ".join(str(cell) for cell in cells) + f" | {sum(cells)} |")
    totals = [sum(counts[(network, kind)] for network in networks) for kind in KINDS]
    lines.append("| **All** | " + " | ".join(f"**{total}**" for total in totals) + f" | **{len(rows)}** |")
    joined = sum(1 for row in rows if row.max_gap_m == 0)
    return "\n".join(lines) + f"\n\n{joined} of {len(rows)} rows join into one line with no holes."


def _excluded_section(excluded: list[Exclusion]) -> str:
    lines = [f"## Excluded ({len(excluded)})", ""]
    if not excluded:
        return "\n".join([*lines, "None."])
    lines += ["| Relation | Reason |", "|---|---|"]
    lines += [f"| {osm_link(exclusion.relation_id, exclusion.name)} | {exclusion.reason} |" for exclusion in excluded]
    return "\n".join(lines)


def _rows_section(title: str, description: str, rows: Iterable[RouteRow]) -> str:
    rows = sorted(rows, key=lambda row: (KINDS.index(row.kind), row.slug))
    lines = [f"## {title} ({len(rows)})"]
    if description:
        lines += ["", description]
    if not rows:
        return "\n".join([*lines, "", "None."])
    lines += [
        "",
        "| Row | Kind | Network | km | Pieces | Largest hole | Official km |",
        "|---|---|---|---|---|---|---|",
    ]
    for row in rows:
        official = f"{row.distance_official_m / 1000:.1f}" if row.distance_official_m else ""
        lines.append(
            f"| {osm_link(_relation_id(row), row.name)} (`{row.slug}`) | {row.kind} | {row.network or ''} "
            f"| {row.distance_m / 1000:.1f} | {row.piece_count} | {_metres(row.max_gap_m)} | {official} |"
        )
    return "\n".join(lines)


def _distance_mismatches(rows: list[RouteRow]) -> list[RouteRow]:
    return [
        row
        for row in rows
        if row.distance_official_m
        and abs(row.distance_m - row.distance_official_m) > DISTANCE_TOLERANCE * row.distance_official_m
    ]


def _relation_id(row: RouteRow) -> int:
    return int(row.id.rsplit(":", 1)[-1])


def osm_link(relation_id: int, name: str | None = None) -> str:
    label = (name or f"relation {relation_id}").replace("|", "/")
    return f"[{label}](https://www.openstreetmap.org/relation/{relation_id})"


def _metres(value: int) -> str:
    return "" if value == 0 else f"{value / 1000:.1f} km" if value >= 1000 else f"{value} m"
