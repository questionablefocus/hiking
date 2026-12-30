"""The quality report's sections on route grouping (route_grouping.py): every merge, grouping and move, and every
name match left on its own, with the distances behind each."""

from .line_overlap import LineMatch
from .quality import osm_link
from .route_grouping import GroupingResult
from .route_rows import RouteRow


def grouping_report(result: GroupingResult) -> str:
    return "\n\n".join([_merges(result), _groupings(result), _moves(result), _left_alone(result)])


def _merges(result: GroupingResult) -> str:
    rows = [
        [_row_link(merge.row), _row_link(merge.stage), merge.reason, *_distances(merge.line_match)]
        for merge in sorted(result.merges, key=lambda merge: (merge.stage.parent_id or "", merge.stage.position or 0))
    ]
    return _section(
        "Merged into the stage they duplicate",
        "Routes that repeat one of their main route's OSM stages. Their rows go, their IDs become aliases of the "
        "stage, the stage takes the cleaner of the two slugs (the other redirects), and their own stages and "
        "variants move under the stage.",
        ["Merged route", "Into the stage", "Why", "Nearest end", "Alongside"],
        rows,
    )


def _groupings(result: GroupingResult) -> str:
    groupings = sorted(
        result.groupings, key=lambda grouping: (grouping.main_route.name, grouping.parent.id, grouping.row.kind)
    )
    rows = [
        [
            _row_link(grouping.row),
            _row_link(grouping.main_route),
            f"{grouping.row.kind} {grouping.row.position}"
            + ("" if grouping.parent.id == grouping.main_route.id else f" of {_row_link(grouping.parent)}"),
            grouping.reason,
            *_distances(grouping.line_match),
        ]
        for grouping in groupings
    ]
    return _section(
        "Grouped under a main route",
        "Routes whose names extend a main route's name and whose lines touch its family, or that the config's "
        "group_overrides place. Only their kind, parent and position change. Distances are from the parent's line.",
        ["Row", "Main route", "As", "Why", "Nearest end", "Alongside"],
        rows,
    )


def _moves(result: GroupingResult) -> str:
    rows = [
        [_row_link(move.row), _row_link(move.merged), f"{move.row.kind} {move.row.position}"] for move in result.moves
    ]
    return _section(
        "Moved to the stage their route was merged into",
        "",
        ["Row", "From the merged route", "Now"],
        rows,
    )


def _left_alone(result: GroupingResult) -> str:
    rows = [
        [_row_link(left.row), _row_link(left.main_route), left.reason, *_distances(left.line_match)]
        for left in sorted(result.left_alone, key=lambda left: (left.main_route.name, left.row.name))
    ]
    return _section(
        "Name matches left on their own",
        "",
        ["Row", "Name matches", "Why", "Nearest end", "Alongside"],
        rows,
    )


def _section(title: str, description: str, header: list[str], rows: list[list[str]]) -> str:
    lines = [f"## {title} ({len(rows)})"]
    if description:
        lines += ["", description]
    if not rows:
        return "\n".join([*lines, "", "None."])
    lines += ["", _table_row(header), _table_row(["---"] * len(header))]
    lines += [_table_row(row) for row in rows]
    return "\n".join(lines)


def _table_row(cells: list[str]) -> str:
    return "| " + " | ".join(cells) + " |"


def _row_link(row: RouteRow) -> str:
    return f"{osm_link(int(row.id.rsplit(':', 1)[-1]), row.name)} (`{row.slug}`)"


def _distances(line_match: LineMatch | None) -> list[str]:
    if line_match is None:
        return ["", ""]
    nearest = line_match.nearest_end_m
    distance = f"{nearest / 1000:.1f} km" if nearest >= 1000 else f"{nearest:.0f} m"
    return [distance, f"{line_match.alongside_share:.0%}"]
