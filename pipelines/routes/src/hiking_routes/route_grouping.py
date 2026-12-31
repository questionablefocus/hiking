"""Routes whose names extend a main route's name, grouped under it: the families OSM doesn't record.

In OSM, the sections, links and alternatives of a route are often relations of their own rather than members of
the main route's relation, so the run plan (discovery.py) makes each one a route of its own. Once every row is
built, this step puts them under their main route.

Which main route (_claim_by_name): a route is a candidate when its name is a main route's name followed by a
separator or a linking word ("Three Choirs Way (Malvern Hills)", "Dales Way Link", "Thames Path - northern bank"),
ignoring case, apostrophes, full stops and the style of dash; the longest matching main name wins. Its line must
touch the main route's family: an end within END_NEAR_M of the main line (or of one of its stages or variants),
or at least ALONGSIDE_SHARE_TO_GROUP of its length alongside it. "Forest Way (Sussex)" is another route entirely.

Where under it (_place), the first that applies:
1. Merged into one of the main route's OSM stages that it duplicates: the same name apart from how numbers are
   written, and each line at least DUPLICATE_SHARE alongside the other. The row goes, its own stages and variants
   move under that stage, and its ID becomes an alias of the stage. The stage takes its slug when that's the
   cleaner one (the stage's own slug then redirects); otherwise its slug redirects. (The Capital Ring has its 15
   sections as stages, and each section again as a route of its own that adds station links.)
2. A variant (an alternative or link) when its name says so (ALTERNATIVE_WORDS: "link", "diversion"...), or
   unless at least ALONGSIDE_SHARE_FOR_STAGE of it lies along the main line.
3. A stage of the main route when the route has no OSM stages, or when it overlaps them by less than
   STAGE_OVERLAP_TO_NEST. (Saint Cuthbert's Way has an OSM stage for one half, and a route for the other.)
4. A stage of the OSM stage most of it (MOSTLY_ALONG_A_STAGE) lies along: two levels. (The Three Choirs Way's
   sections lie inside its 3 legs.)
5. Otherwise, lying across the OSM stages, a variant.

A parent that gains stages has all of them renumbered along it (round a loop, from its first stage); new variants
are numbered after its own. Rows keep their IDs and slugs and change only kind, parent_id and position, except
merged ones. The config's group_overrides force a parent, keep a route on its own or force a kind. The run's
quality report lists every merge, grouping and move, and every name match left on its own
(route_grouping_report.py).
"""

import re
import unicodedata
from collections.abc import Iterable, Mapping
from dataclasses import dataclass, replace
from functools import cache
from typing import Literal

from .config import GroupingOverride
from .line_overlap import LineMatch, LineOverlap
from .route_family import Kind
from .route_rows import RouteRow, route_id
from .stitching import StitchedLine

END_NEAR_M = 300
ALONGSIDE_SHARE_TO_GROUP = 0.5
ALONGSIDE_SHARE_FOR_STAGE = 0.8
DUPLICATE_SHARE = 0.98
STAGE_OVERLAP_TO_NEST = 0.2
MOSTLY_ALONG_A_STAGE = 0.5  # a section straddling two OSM stages goes under the one holding most of it

NAME_SEPARATORS = ("(", "-", ":", ",", "/", "[")
ALTERNATIVE_WORDS = {
    "alternate",
    "alternative",
    "connection",
    "connector",
    "diversion",
    "extension",
    "link",
    "links",
    "loop",
    "option",
    "spur",
    "variant",
}
LINKING_WORDS = ALTERNATIVE_WORDS | {"section", "stage"}


@dataclass(frozen=True)
class Grouping:
    """A route put under its main route, or under one of the main route's stages."""

    row: RouteRow  # as grouped: its new kind, parent_id and position
    parent: RouteRow
    main_route: RouteRow
    reason: str
    line_match: LineMatch | None  # against the parent's line


@dataclass(frozen=True)
class Merge:
    """A route that duplicated one of its main route's stages, merged into that stage."""

    row: RouteRow  # as it was
    stage: RouteRow
    reason: str
    line_match: LineMatch | None


@dataclass(frozen=True)
class Move:
    """A stage or variant of a merged route, moved under the stage it was merged into."""

    row: RouteRow  # as moved
    merged: RouteRow


@dataclass(frozen=True)
class NameMatchLeftAlone:
    row: RouteRow
    main_route: RouteRow
    reason: str
    line_match: LineMatch | None


@dataclass(frozen=True)
class GroupingResult:
    rows: list[RouteRow]
    groupings: list[Grouping]
    merges: list[Merge]
    moves: list[Move]
    left_alone: list[NameMatchLeftAlone]

    @property
    def merged_into(self) -> dict[str, str]:
        """Merged row ID → the stage it now lives on, for the route and slug aliases."""
        return {merge.row.id: merge.stage.id for merge in self.merges}


def group_named_routes(
    rows: list[RouteRow], lines: Mapping[str, StitchedLine], overrides: Iterable[GroupingOverride] = ()
) -> GroupingResult:
    """The run's rows with name-matched, line-confirmed routes put under their main route.
    lines: each row's stitched line, by row ID."""
    overrides_by_id = {route_id(override.relation_id): override for override in overrides}
    tree = _RowTree(rows, LineOverlap(lines))
    claims, left_alone = _claim_by_name(tree, overrides_by_id)
    placements = {child_id: _place(tree, child_id, claim, overrides_by_id) for child_id, claim in claims.items()}
    return _apply(tree, placements, left_alone)


@cache
def normalised_name(name: str) -> str:
    """A name for matching: case folded, apostrophes and full stops dropped, "Saint" as "St", "&" as "and", every
    dash as " - " and single spaces."""
    text = unicodedata.normalize("NFKC", name).casefold()
    text = re.sub("['\u2018\u2019`.]", "", text)
    text = re.sub(r"\bsaint\b", "st", text).replace("&", " and ")
    text = re.sub("\\s*[-\u2010\u2011\u2013\u2014]\\s*", " - ", text)
    return re.sub(r"\s+", " ", text).strip()


def extends_name(name: str, main_name: str) -> bool:
    """True when name is main_name followed by a separator ("Capital Ring (Section 03)", "Thames Path - northern
    bank") or a linking word ("Dales Way Link"), after normalising both."""
    name, main_name = normalised_name(name), normalised_name(main_name)
    if not main_name or not name.startswith(main_name) or name == main_name:
        return False
    rest = name[len(main_name) :]
    if rest.lstrip()[:1] in NAME_SEPARATORS:
        return True
    next_word = re.match(r" ([^\W\d_]+)", rest)
    return bool(next_word) and next_word.group(1) in LINKING_WORDS


def names_an_alternative(name: str, main_name: str) -> bool:
    """True when what name adds to main_name has a word such as link, spur or diversion: "Capital Ring
    (diversion for flooding)" is an alternative even though it runs right alongside the ring."""
    added = normalised_name(name)[len(normalised_name(main_name)) :]
    return bool(ALTERNATIVE_WORDS & set(re.findall(r"[^\W\d_]+", added)))


def same_name_but_numbering(name: str, other: str) -> bool:
    """True for "Capital Ring (Section 3)" and "Capital Ring (Section 03)"."""

    def comparable(text: str) -> str:
        return re.sub(r"\b0+(\d)", r"\1", normalised_name(text))

    return comparable(name) == comparable(other)


class _RowTree:
    """The run's rows by parent, and how their lines lie against each other."""

    def __init__(self, rows: list[RouteRow], overlap: LineOverlap):
        self.rows = rows
        self.by_id = {row.id: row for row in rows}
        self.overlap = overlap
        self.main_routes = [row for row in rows if row.kind == "route"]
        self._children_by_parent: dict[str, list[RouteRow]] = {}
        for row in rows:
            if row.parent_id is not None:
                self._children_by_parent.setdefault(row.parent_id, []).append(row)

    def children(self, parent_id: str, kind: Kind | None = None) -> list[RouteRow]:
        children = self._children_by_parent.get(parent_id, ())
        return list(children) if kind is None else [row for row in children if row.kind == kind]

    def main_route_of(self, row: RouteRow) -> RouteRow:
        while row.parent_id is not None:
            row = self.by_id[row.parent_id]
        return row


@dataclass(frozen=True)
class _Claim:
    """A route found to belong under a main route, before deciding where."""

    main_route: RouteRow
    reason: str
    line_match: LineMatch | None  # against the main route's line


def _claim_by_name(
    tree: _RowTree, overrides: dict[str, GroupingOverride]
) -> tuple[dict[str, _Claim], list[NameMatchLeftAlone]]:
    """Each candidate's main route. Candidates go shortest name first, so a route's possible main routes (shorter
    names) are settled before it. Passes repeat while claims change: a new claim can let another route touch a
    family (a link off a link), and a route that is claimed can't be anyone's main route, so the claims on it are
    looked at again."""
    claims: dict[str, _Claim] = {}
    left_alone: dict[str, NameMatchLeftAlone] = {}
    candidates = sorted(tree.main_routes, key=lambda row: (len(normalised_name(row.name)), row.id))
    for _ in range(len(candidates) + 1):  # each pass settles at least one more level of a chain
        changed = False
        for row in (row for row in candidates if row.id not in claims):
            outcome = _claim_one(tree, row, claims, overrides)
            if isinstance(outcome, _Claim):
                claims[row.id] = outcome
                left_alone.pop(row.id, None)
                for orphan in [child_id for child_id, claim in claims.items() if claim.main_route.id == row.id]:
                    del claims[orphan]
                changed = True
            elif outcome is not None:
                left_alone[row.id] = outcome
        if not changed:
            break
    return claims, list(left_alone.values())


def _claim_one(
    tree: _RowTree, row: RouteRow, claims: dict[str, _Claim], overrides: dict[str, GroupingOverride]
) -> _Claim | NameMatchLeftAlone | None:
    override = overrides.get(row.id)
    name_matches = sorted(
        (main for main in tree.main_routes if main.id not in claims and extends_name(row.name, main.name)),
        key=lambda main: (-len(normalised_name(main.name)), main.id),
    )
    if override and override.kind == "route":
        reason = f"kept on its own by the config: {override.reason}"
        return NameMatchLeftAlone(row, name_matches[0], reason, None) if name_matches else None
    if override and override.parent_relation_id is not None:
        parent_id = route_id(override.parent_relation_id)
        if parent_id == row.id:
            raise ValueError(f"group_overrides: relation {override.relation_id} can't be its own parent")
        main = tree.by_id.get(parent_id)
        if main is None:
            raise ValueError(f"group_overrides: relation {override.parent_relation_id} isn't a row of this run")
        if main.kind != "route":
            raise ValueError(
                f"group_overrides: parent relation {override.parent_relation_id} is a {main.kind}, not a route"
            )
        if main.id in claims:
            raise ValueError(
                f"group_overrides: parent relation {override.parent_relation_id} is itself grouped under another route"
            )
        return _Claim(main, f"parent set by the config: {override.reason}", tree.overlap.match(row.id, main.id))
    for main in name_matches:
        line_match = tree.overlap.match(row.id, main.id)
        if line_match and _touches(line_match):
            return _Claim(main, "name and line", line_match)
        touched = _touched_member(tree, row, main, claims)
        if touched:
            return _Claim(main, f"name, and its line touches {touched.name}", line_match)
    if not name_matches:
        return None
    main = name_matches[0]
    reason = "name matches but the line doesn't touch the main route"
    return NameMatchLeftAlone(row, main, reason, tree.overlap.match(row.id, main.id))


def _touches(line_match: LineMatch) -> bool:
    return line_match.nearest_end_m <= END_NEAR_M or line_match.alongside_share >= ALONGSIDE_SHARE_TO_GROUP


def _touched_member(tree: _RowTree, row: RouteRow, main: RouteRow, claims: dict[str, _Claim]) -> RouteRow | None:
    """A stage or variant of the main route (its own, or claimed so far) whose line this route's line touches."""
    claimed = [tree.by_id[child_id] for child_id, claim in claims.items() if claim.main_route.id == main.id]
    for member in sorted(tree.children(main.id) + claimed, key=lambda member: member.id):
        line_match = tree.overlap.match(row.id, member.id)
        if line_match and _touches(line_match):
            return member
    return None


@dataclass(frozen=True)
class _Placement:
    action: Literal["merge", "stage", "variant"]
    parent: RouteRow  # the stage merged into, or the new parent
    reason: str


def _place(tree: _RowTree, child_id: str, claim: _Claim, overrides: dict[str, GroupingOverride]) -> _Placement:
    main, line_match = claim.main_route, claim.line_match
    override = overrides.get(child_id)
    if override and override.kind in ("stage", "variant"):
        return _Placement(override.kind, main, f"{claim.reason}; a {override.kind} by the config")
    osm_stages = tree.children(main.id, "stage")
    duplicated = next((stage for stage in osm_stages if _duplicates(tree, tree.by_id[child_id], stage)), None)
    if duplicated:
        return _Placement("merge", duplicated, f"{claim.reason}; duplicates the stage {duplicated.name}")
    if names_an_alternative(tree.by_id[child_id].name, main.name):
        return _Placement("variant", main, f"{claim.reason}; named as an alternative or link")
    if line_match is None or line_match.alongside_share < ALONGSIDE_SHARE_FOR_STAGE:
        return _Placement("variant", main, claim.reason)
    if not osm_stages:
        return _Placement("stage", main, claim.reason)
    overlap = tree.overlap.alongside_share(child_id, [stage.id for stage in osm_stages])
    if overlap < STAGE_OVERLAP_TO_NEST:
        return _Placement("stage", main, f"{claim.reason}; outside the route's OSM stages ({overlap:.0%} overlap)")
    share_along = {stage.id: tree.overlap.alongside_share(child_id, [stage.id]) for stage in osm_stages}
    host = max(osm_stages, key=lambda stage: (share_along[stage.id], stage.id))
    if share_along[host.id] >= MOSTLY_ALONG_A_STAGE:
        share = share_along[host.id]
        return _Placement("stage", host, f"{claim.reason}; {share:.0%} of it lies along the OSM stage {host.name}")
    return _Placement("variant", main, f"{claim.reason}; lies along the route, but across its OSM stages")


def _duplicates(tree: _RowTree, row: RouteRow, stage: RouteRow) -> bool:
    if not same_name_but_numbering(row.name, stage.name):
        return False
    each_way = [tree.overlap.alongside_share(row.id, [stage.id]), tree.overlap.alongside_share(stage.id, [row.id])]
    return min(each_way) >= DUPLICATE_SHARE


def _apply(tree: _RowTree, placements: dict[str, _Placement], left_alone: list[NameMatchLeftAlone]) -> GroupingResult:
    """The rows with every placement made: merged rows dropped and their children moved, grouped rows given their
    new kind and parent, and the positions of every parent that gained children."""
    rows = {row.id: row for row in tree.rows}
    merged = {child_id: placement for child_id, placement in placements.items() if placement.action == "merge"}
    grouped = {child_id: placement for child_id, placement in placements.items() if placement.action != "merge"}
    moved_from: dict[str, RouteRow] = {}
    for child_id, placement in merged.items():
        for child in tree.children(child_id):
            rows[child.id] = replace(child, parent_id=placement.parent.id)
            moved_from[child.id] = rows[child_id]
        stage = rows[placement.parent.id]
        main = tree.main_route_of(placement.parent)
        rows[stage.id] = replace(stage, slug=_cleaner_slug(stage, rows.pop(child_id), main))
    for child_id, placement in grouped.items():
        rows[child_id] = replace(rows[child_id], kind=placement.action, parent_id=placement.parent.id)
    rows = _numbered(tree, rows, joined=set(grouped) | set(moved_from))
    return GroupingResult(
        rows=[rows[row.id] for row in tree.rows if row.id in rows],
        groupings=[
            Grouping(
                rows[child_id],
                placement.parent,
                tree.main_route_of(placement.parent),
                placement.reason,
                tree.overlap.match(child_id, placement.parent.id),
            )
            for child_id, placement in sorted(grouped.items())
        ],
        merges=[
            Merge(
                tree.by_id[child_id],
                rows[placement.parent.id],
                placement.reason,
                tree.overlap.match(child_id, placement.parent.id),
            )
            for child_id, placement in sorted(merged.items())
        ],
        moves=[Move(rows[child_id], merged_row) for child_id, merged_row in sorted(moved_from.items())],
        left_alone=sorted(left_alone, key=lambda left: left.row.id),
    )


def _cleaner_slug(stage: RouteRow, merged: RouteRow, main: RouteRow) -> str:
    """The slug a merged stage keeps: the merged route's, when the stage's only adds what slugs.py added to it: the
    relation ID appended to tell the two apart (capital-ring-section-03-6084014 → capital-ring-section-03), or the
    main route's slug put in front of a name that doesn't start with it (london-outer-orbital-path-london-loop-
    section-1 → london-loop-section-1). The stage's old slug then redirects."""
    stage_relation_id = stage.id.rsplit(":", 1)[-1]
    slugs_with_additions = (f"{merged.slug}-{stage_relation_id}", f"{main.slug}-{merged.slug}")
    return merged.slug if stage.slug in slugs_with_additions else stage.slug


def _numbered(tree: _RowTree, rows: dict[str, RouteRow], joined: set[str]) -> dict[str, RouteRow]:
    """Positions for the parents that gained children: all their stages renumbered along them, and the new
    variants after their own ones."""
    numbered = dict(rows)
    for parent_id, kind in sorted({(rows[child_id].parent_id, rows[child_id].kind) for child_id in joined}):
        siblings = [row for row in rows.values() if row.parent_id == parent_id and row.kind == kind]
        if kind == "stage":
            origin = _loop_origin(tree, rows[parent_id])
            in_order = tree.overlap.in_walking_order([row.id for row in siblings], parent_id, origin)
        else:
            own = sorted((row for row in siblings if row.id not in joined), key=lambda row: (row.position or 0, row.id))
            new = tree.overlap.in_walking_order([row.id for row in siblings if row.id in joined], parent_id, None)
            in_order = [row.id for row in own] + new
        for position, child_id in enumerate(in_order):
            numbered[child_id] = replace(numbered[child_id], position=position)
    return numbered


def _loop_origin(tree: _RowTree, parent: RouteRow) -> str | None:
    """For a loop, the stage its numbering starts from: the OSM stage already numbered first (route_family.py
    numbers a loop's stages from its first-listed one). None for a parent that isn't a loop."""
    if not (parent.roundtrip or tree.overlap.closes(parent.id)):
        return None
    first = next((row for row in tree.children(parent.id, "stage") if row.position == 0), None)
    return first.id if first else None
