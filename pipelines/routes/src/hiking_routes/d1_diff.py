"""What a run changes in core.routes, as ordered, budgeted units of SQL.

The live rows are read first (about 1,100 rows read), then compared with the run's rows, so only real changes are
written: D1's free plan allows 100,000 rows written a day across the account, and this job's share is 20,000.

Changes are grouped into units, one per route family, applied in this order:
1. families or rows that left the import (children deleted before their route);
2. changed families: nwn, then iwn, then rwn routes, then by relation ID; within a family the
   route before its stages and variants, so a run that stops early never leaves a stage without its route or a
   family half-written.
A run applies whole units until the next one would go over its write budget; the rest wait for the next run.

The rows written per statement are estimates (see ESTIMATED_ROWS_WRITTEN): D1 counts the row plus every index
entry it touches, and the FTS triggers add a few more rows in routes_fts's shadow tables.
"""

import json
from collections import Counter
from collections.abc import Callable, Iterable, Mapping
from dataclasses import dataclass, field, replace

from .d1_sql import sql_literal, storable_value
from .route_rows import RouteRow

# Rows written per statement. routes has 4 indexes (primary key, slug, bbox, parent); a name, local name or ref
# change also runs the FTS triggers (a delete and an insert in routes_fts's shadow tables).
ESTIMATED_ROWS_WRITTEN = {
    "insert": 5 + 3,  # row, 4 index entries, FTS insert
    "delete": 5 + 3,
    "update": 1,  # the row, plus INDEX_COLUMNS and FTS_COLUMNS below when they change
    "index": 2,  # per index whose columns change (old entry out, new entry in)
    "fts": 6,  # name, local name or ref changed: FTS delete and insert
    "small": 2,  # an alias row, a parked slug, the import_runs row
}
INDEX_COLUMNS = {
    "slug": {"slug"},
    "bbox": {"min_lon", "max_lon", "min_lat", "max_lat"},
    "parent": {"parent_id", "kind", "position"},
}
FTS_COLUMNS = {"name", "local_name", "ref"}  # the columns routes_fts indexes (migration 0007)
COMPARED_COLUMNS = [column for column in RouteRow.columns() if column not in ("id", "imported_at")]
NETWORK_ORDER = {"nwn": 0, "iwn": 1, "rwn": 2}

Query = Callable[[str], list[dict]]


@dataclass(frozen=True)
class LiveState:
    rows: dict[str, dict]  # id → the routes row as stored
    aliases: dict[str, str]  # route_aliases: old_id → new_id
    slug_aliases: dict[str, str]  # route_slug_aliases: old_slug → route_id
    other_countries_slugs: frozenset[str] = frozenset()  # slugs of rows another run owns (see owned_by)

    def owned_by(self, countries: Iterable[str]) -> "LiveState":
        """The rows a run over these countries owns: those passing through any of them. Runs over other countries
        (the UK, and the D5 routes abroad) own the rest, so this run never changes or deletes them. Their slugs are
        kept, so the run can't take one."""
        countries = set(countries)
        owned = {row_id: row for row_id, row in self.rows.items() if countries & set(json.loads(row["countries"]))}
        others = frozenset(row["slug"] for row_id, row in self.rows.items() if row_id not in owned)
        return replace(self, rows=owned, other_countries_slugs=others)


def read_live_state(query: Query) -> LiveState:
    rows = query(f"SELECT {', '.join(RouteRow.columns())} FROM routes")
    aliases = query("SELECT old_id, new_id FROM route_aliases")
    slug_aliases = query("SELECT old_slug, route_id FROM route_slug_aliases")
    return LiveState(
        rows={row["id"]: row for row in rows},
        aliases={alias["old_id"]: alias["new_id"] for alias in aliases},
        slug_aliases={alias["old_slug"]: alias["route_id"] for alias in slug_aliases},
    )


@dataclass
class ChangeUnit:
    """One family's changes, applied together."""

    label: str
    statements: list[str] = field(default_factory=list)
    estimated_rows_written: int = 0
    changes: Counter = field(default_factory=Counter)  # insert / update / delete → rows
    written_ids: list[str] = field(default_factory=list)  # rows inserted or updated
    deleted_rows: list[dict] = field(default_factory=list)

    def add(self, statement: str, rows_written: int) -> None:
        self.statements.append(statement)
        self.estimated_rows_written += rows_written

    @property
    def row_changes(self) -> int:
        return sum(self.changes.values())


def plan_changes(
    live: LiveState, rows: list[RouteRow], now: str, merged_into: Mapping[str, str] | None = None
) -> list[ChangeUnit]:
    """Every change the run needs, as units in the order they must be applied. merged_into: rows the run merged
    into another (route_grouping.py), old ID → new ID; their IDs and slugs become aliases of the new row."""
    taken = sorted({row.slug for row in rows} & live.other_countries_slugs)
    if taken:
        raise ValueError(f"These slugs belong to routes in other countries' runs: {', '.join(taken)}")
    planner = _Planner(live, rows, now, merged_into or {})
    return planner.plan()


def select_within_budget(units: list[ChangeUnit], max_rows_written: int) -> tuple[list[ChangeUnit], list[ChangeUnit]]:
    """The units to apply now (in order, stopping at the first that doesn't fit), and the ones left pending."""
    budget = max_rows_written - ESTIMATED_ROWS_WRITTEN["small"]  # the import_runs row
    for index, unit in enumerate(units):
        if unit.estimated_rows_written > budget:
            if index == 0:
                raise ValueError(
                    f"{unit.label} alone needs ~{unit.estimated_rows_written} rows written: raise the budget"
                )
            return units[:index], units[index:]
        budget -= unit.estimated_rows_written
    return units, []


class _Planner:
    def __init__(self, live: LiveState, rows: list[RouteRow], now: str, merged_into: Mapping[str, str]):
        self.live = live
        self.now = sql_literal(now)
        self.new = {row.id: row for row in rows}
        self.new_slugs = {row.slug for row in rows}
        self.slug_holder = {row["slug"]: row_id for row_id, row in live.rows.items()}  # as the plan progresses
        leaving = {row_id: row for row_id, row in live.rows.items() if row_id not in self.new}
        arriving_slugs = {row.slug: row.id for row in rows if row.id not in live.rows}
        # Rows replaced by another: a route leaving while a new ID arrives with its slug (the same route, recreated
        # in OSM), and rows the run merged into another (route_grouping.py).
        self.replaced_by = {
            old: arriving_slugs[row["slug"]] for old, row in leaving.items() if row["slug"] in arriving_slugs
        }
        self.replaced_by |= {old: new for old, new in merged_into.items() if old in leaving and new in self.new}
        self.leaving = {row_id: row for row_id, row in leaving.items() if row_id not in self.replaced_by}
        self.live_parents = {row_id: row["parent_id"] for row_id, row in live.rows.items()}
        self._parked: list[tuple[int, str]] = []  # (unit_index, parked_row_id)
        self._released_slugs: dict[str, int] = {}  # slug → unit_index that freed it
        self._claimed_slugs: dict[str, int] = {}  # slug → unit_index that took it
        self._touched_rows: dict[str, int] = {}  # row_id → unit_index that wrote or deleted it
        self._current_unit_index = -1

    def plan(self) -> list[ChangeUnit]:
        units = self._delete_units() + self._change_units()
        return self._merge_slug_connected(units)

    def _delete_units(self) -> list[ChangeUnit]:
        families: dict[str, list[dict]] = {}
        for row in self.leaving.values():
            families.setdefault(_top_level_id(row["id"], self.live_parents), []).append(row)
        units = []
        for family_id in sorted(families):
            unit = ChangeUnit(f"remove {family_id}")
            self._current_unit_index += 1
            for row in sorted(families[family_id], key=lambda row: row["kind"] == "route"):  # children first
                self._delete(unit, row)
            units.append(unit)
        return units

    def _change_units(self) -> list[ChangeUnit]:
        families: dict[str, list[RouteRow]] = {}
        new_parents = {row.id: row.parent_id for row in self.new.values()}
        for row in self.new.values():
            families.setdefault(_top_level_id(row.id, new_parents), []).append(row)
        units = []
        for family_id in sorted(families, key=lambda family_id: self._priority(families[family_id], family_id)):
            members = sorted(families[family_id], key=lambda row: (row.kind != "route", row.kind, row.position or 0))
            unit = ChangeUnit(f"route {family_id}")
            self._current_unit_index += 1
            for old_id, new_id in self.replaced_by.items():
                if new_id in {row.id for row in members}:
                    self._delete(unit, self.live.rows[old_id], replaced_by=new_id)
            for row in members:
                self._write(unit, row)
            if unit.statements:
                units.append(unit)
            else:
                self._current_unit_index -= 1
        return units

    def _merge_slug_connected(self, units: list[ChangeUnit]) -> list[ChangeUnit]:
        """Merge units connected by slug parking or slug handoffs into atomic units so a parked slug is always
        reassigned in the same D1 batch, even when the write budget splits a run."""
        if len(units) < 2:
            return units
        parent = list(range(len(units)))

        def root(index: int) -> int:
            while parent[index] != index:
                parent[index] = parent[parent[index]]
                index = parent[index]
            return index

        def connect(a: int, b: int) -> None:
            ra, rb = root(a), root(b)
            if ra != rb:
                parent[max(ra, rb)] = min(ra, rb)

        for unit_index, parked_row_id in self._parked:
            if parked_row_id in self._touched_rows:
                connect(unit_index, self._touched_rows[parked_row_id])
        for slug, releaser in self._released_slugs.items():
            if (claimer := self._claimed_slugs.get(slug)) is not None:
                connect(releaser, claimer)

        components: dict[int, list[int]] = {}
        for index in range(len(units)):
            components.setdefault(root(index), []).append(index)

        merged: list[ChangeUnit] = []
        for indexes in sorted(components.values(), key=lambda group: group[0]):
            if len(indexes) == 1:
                merged.append(units[indexes[0]])
                continue
            group = [units[i] for i in indexes]
            merged.append(
                ChangeUnit(
                    label=", ".join(unit.label for unit in group),
                    statements=[statement for unit in group for statement in unit.statements],
                    estimated_rows_written=sum(unit.estimated_rows_written for unit in group),
                    changes=sum((unit.changes for unit in group), Counter()),
                    written_ids=[row_id for unit in group for row_id in unit.written_ids],
                    deleted_rows=[row for unit in group for row in unit.deleted_rows],
                )
            )
        return merged

    def _priority(self, members: list[RouteRow], family_id: str) -> tuple:
        route = next((row for row in members if row.id == family_id), None)
        network = route.network if route else None
        return (NETWORK_ORDER.get(network, len(NETWORK_ORDER)), int(family_id.rsplit(":", 1)[-1]))

    def _delete(self, unit: ChangeUnit, row: dict, replaced_by: str | None = None) -> None:
        row_id = sql_literal(row["id"])
        unit.add(f"DELETE FROM routes WHERE id = {row_id}", ESTIMATED_ROWS_WRITTEN["delete"])
        unit.changes["delete"] += 1
        unit.deleted_rows.append(row)
        self._touched_rows[row["id"]] = self._current_unit_index
        self._released_slugs[row["slug"]] = self._current_unit_index
        self._release_slug(row["id"], row["slug"])
        has_aliases = row["id"] in self.live.aliases.values()
        has_slug_aliases = row["id"] in self.live.slug_aliases.values()
        if replaced_by is None:
            if has_aliases:
                unit.add(f"DELETE FROM route_aliases WHERE new_id = {row_id}", ESTIMATED_ROWS_WRITTEN["small"])
            if has_slug_aliases:
                unit.add(f"DELETE FROM route_slug_aliases WHERE route_id = {row_id}", ESTIMATED_ROWS_WRITTEN["small"])
            return
        new_id = sql_literal(replaced_by)
        unit.add(
            f"INSERT INTO route_aliases (old_id, new_id, created_at) VALUES ({row_id}, {new_id}, {self.now}) "
            "ON CONFLICT (old_id) DO UPDATE SET new_id = excluded.new_id, created_at = excluded.created_at",
            ESTIMATED_ROWS_WRITTEN["small"],
        )
        if has_aliases:
            unit.add(
                f"UPDATE route_aliases SET new_id = {new_id} WHERE new_id = {row_id}", ESTIMATED_ROWS_WRITTEN["small"]
            )
        if has_slug_aliases:
            unit.add(
                f"UPDATE route_slug_aliases SET route_id = {new_id} WHERE route_id = {row_id}",
                ESTIMATED_ROWS_WRITTEN["small"],
            )
        if row["slug"] not in self.new_slugs:  # merged into a row with its own slug: the old one redirects to it
            unit.add(
                "INSERT INTO route_slug_aliases (old_slug, route_id, created_at) "
                f"VALUES ({sql_literal(row['slug'])}, {new_id}, {self.now}) "
                "ON CONFLICT (old_slug) DO UPDATE SET route_id = excluded.route_id, created_at = excluded.created_at",
                ESTIMATED_ROWS_WRITTEN["small"],
            )

    def _write(self, unit: ChangeUnit, row: RouteRow) -> None:
        live_row = self.live.rows.get(row.id)
        new_values = {
            column: storable_value(value) for column, value in zip(RouteRow.columns(), row.values(), strict=True)
        }
        if live_row is None:
            changed = set(RouteRow.columns())
        else:
            changed = {column for column in COMPARED_COLUMNS if live_row[column] != new_values[column]}
            if not changed:
                return
            changed.add("imported_at")
        self._free_slug_for(unit, row)
        if live_row is None:
            columns = RouteRow.columns()
            values = ", ".join(sql_literal(new_values[column]) for column in columns)
            unit.add(f"INSERT INTO routes ({', '.join(columns)}) VALUES ({values})", ESTIMATED_ROWS_WRITTEN["insert"])
            unit.changes["insert"] += 1
            if row.id in self.live.aliases:  # an ID that had been replaced is back
                unit.add(
                    f"DELETE FROM route_aliases WHERE old_id = {sql_literal(row.id)}", ESTIMATED_ROWS_WRITTEN["small"]
                )
        else:
            assignments = ", ".join(f"{column} = {sql_literal(new_values[column])}" for column in sorted(changed))
            unit.add(f"UPDATE routes SET {assignments} WHERE id = {sql_literal(row.id)}", _update_cost(changed))
            unit.changes["update"] += 1
            self._alias_old_slug(unit, row, live_row)
        if row.slug in self.live.slug_aliases:  # the slug is in use again
            unit.add(
                f"DELETE FROM route_slug_aliases WHERE old_slug = {sql_literal(row.slug)}",
                ESTIMATED_ROWS_WRITTEN["small"],
            )
        if live_row is not None and live_row["slug"] != row.slug:
            self._released_slugs[live_row["slug"]] = self._current_unit_index
            self._release_slug(row.id, live_row["slug"])
        if live_row is None or live_row["slug"] != row.slug:
            self._claimed_slugs[row.slug] = self._current_unit_index
        self.slug_holder[row.slug] = row.id
        self._touched_rows[row.id] = self._current_unit_index
        unit.written_ids.append(row.id)

    def _free_slug_for(self, unit: ChangeUnit, row: RouteRow) -> None:
        """If another row still holds this slug (it's changing too, but later), park that row's slug on its ID
        until its own change runs. Slugs are unique, so the two can't hold it at once."""
        holder = self.slug_holder.get(row.slug)
        if holder is None or holder == row.id:
            return
        unit.add(f"UPDATE routes SET slug = id WHERE id = {sql_literal(holder)}", ESTIMATED_ROWS_WRITTEN["small"] + 2)
        self._parked.append((self._current_unit_index, holder))
        self.slug_holder.pop(row.slug)
        self.slug_holder[holder] = holder

    def _release_slug(self, row_id: str, slug: str) -> None:
        if self.slug_holder.get(slug) == row_id:
            del self.slug_holder[slug]

    def _alias_old_slug(self, unit: ChangeUnit, row: RouteRow, live_row: dict) -> None:
        old_slug = live_row["slug"]
        if old_slug == row.slug or old_slug == row.id or old_slug in self.new_slugs:
            return  # unchanged, parked by an earlier run, or now another route's slug
        unit.add(
            "INSERT INTO route_slug_aliases (old_slug, route_id, created_at) "
            f"VALUES ({sql_literal(old_slug)}, {sql_literal(row.id)}, {self.now}) "
            "ON CONFLICT (old_slug) DO UPDATE SET route_id = excluded.route_id, created_at = excluded.created_at",
            ESTIMATED_ROWS_WRITTEN["small"],
        )


def _top_level_id(row_id: str, parents: Mapping[str, str | None]) -> str:
    """The main route a row belongs to, through any stage it's nested in, so a family loads as one unit."""
    seen = {row_id}
    while (parent := parents.get(row_id)) and parent not in seen:
        seen.add(parent)
        row_id = parent
    return row_id


def _update_cost(changed: set[str]) -> int:
    cost = ESTIMATED_ROWS_WRITTEN["update"]
    cost += sum(ESTIMATED_ROWS_WRITTEN["index"] for columns in INDEX_COLUMNS.values() if columns & changed)
    if FTS_COLUMNS & changed:
        cost += ESTIMATED_ROWS_WRITTEN["fts"]
    return cost


def describe(applied: list[ChangeUnit], pending: list[ChangeUnit]) -> str:
    def totals(units):
        counts = sum((unit.changes for unit in units), Counter())
        return f"{counts['insert']} inserts, {counts['update']} updates, {counts['delete']} deletes"

    estimate = sum(unit.estimated_rows_written for unit in applied)
    lines = [f"Applying {len(applied)} route families: {totals(applied)}, ~{estimate} rows written"]
    if pending:
        lines.append(f"Pending for the next run: {len(pending)} route families: {totals(pending)}")
    return "\n".join(lines)


def parse_wrangler_json(output: str) -> list[dict]:
    """The JSON array in Wrangler's output, skipping any non-TTY progress/banner lines before it."""
    lines = output.splitlines()
    json_start = next((index for index, line in enumerate(lines) if line.lstrip().startswith("[")), len(lines))
    return json.loads("\n".join(lines[json_start:]))


def live_json_rows(output: str) -> list[dict]:
    """Rows from `wrangler d1 execute --json --command`."""
    return parse_wrangler_json(output)[0]["results"]
