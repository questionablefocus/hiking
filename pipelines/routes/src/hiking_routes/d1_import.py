"""The SQL that loads a run into core.routes, for `wrangler d1 execute --file`.

Rows go into routes_staging one INSERT at a time, then a few set-based statements bring routes in line:

1. record an alias when a route that's leaving hands its slug to a new ID (OSM recreated the relation);
2. record a slug alias (old slug → route ID) for every route whose slug changes, keep slug aliases pointing at
   current IDs, and drop the ones whose slug is in use again or whose route is gone;
3. delete routes the run didn't see;
4. park the slugs of rows whose slug is changing, so two rows can swap slugs without a unique-key clash;
5. upsert every staged row by ID, but only write rows whose data changed (never INSERT OR REPLACE: that skips
   the FTS delete trigger). imported_at alone doesn't count as a change, so it records when the row last
   changed, and an unchanged run writes almost nothing (D1 bills and limits rows written);
6. empty the staging table. The name search index follows routes through its triggers.
7. record the run in import_runs. It's the last statement, so only a load that got this far is recorded.

Values are inlined as SQL literals, so there are no bound parameters (D1 allows 100 per query), and each
statement is checked against D1's 100 KB statement limit.
"""

import math
from dataclasses import dataclass
from pathlib import Path

from .route_rows import RouteRow

MAX_STATEMENT_BYTES = 100_000
DATASET = "routes"
UNCHANGING = {"id", "imported_at"}  # not compared when deciding whether a row changed


@dataclass(frozen=True)
class Provenance:
    """What a run was built from, recorded in import_runs once the load succeeds."""

    source: str
    source_timestamp: str | None
    started_at: str


def write_import_sql(rows: list[RouteRow], provenance: Provenance, path: Path) -> Path:
    statements = import_statements(rows, provenance)
    for statement in statements:
        size = len(statement.encode())
        if size >= MAX_STATEMENT_BYTES:
            raise ValueError(f"A statement is {size} bytes, over D1's {MAX_STATEMENT_BYTES}: {statement[:120]}…")
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("".join(f"{statement};\n" for statement in statements))
    return path


def import_statements(rows: list[RouteRow], provenance: Provenance) -> list[str]:
    columns = RouteRow.columns()
    column_list = ", ".join(columns)
    updates = ", ".join(f"{column} = excluded.{column}" for column in columns if column != "id")
    changed = " OR ".join(f"routes.{column} IS NOT excluded.{column}" for column in columns if column not in UNCHANGING)
    now = sql_literal(provenance.started_at)
    return [
        "DELETE FROM routes_staging",
        *[f"INSERT INTO routes_staging ({column_list}) VALUES ({_values(row)})" for row in rows],
        "INSERT INTO route_aliases (old_id, new_id, created_at) "
        "SELECT routes.id, routes_staging.id, " + now + " FROM routes "
        "JOIN routes_staging ON routes_staging.slug = routes.slug AND routes_staging.id <> routes.id "
        "WHERE routes.id NOT IN (SELECT id FROM routes_staging) "
        "ON CONFLICT (old_id) DO UPDATE SET new_id = excluded.new_id, created_at = excluded.created_at",
        "UPDATE route_aliases SET new_id = (SELECT newer.new_id FROM route_aliases AS newer "
        "WHERE newer.old_id = route_aliases.new_id) "
        "WHERE new_id IN (SELECT old_id FROM route_aliases)",
        "DELETE FROM route_aliases WHERE old_id IN (SELECT id FROM routes_staging)",
        *_slug_alias_statements(now),
        "DELETE FROM routes WHERE id NOT IN (SELECT id FROM routes_staging)",
        "UPDATE routes SET slug = id WHERE id IN "
        "(SELECT routes_staging.id FROM routes_staging JOIN routes USING (id) "
        "WHERE routes_staging.slug <> routes.slug)",
        f"INSERT INTO routes ({column_list}) SELECT {column_list} FROM routes_staging WHERE true "
        f"ON CONFLICT (id) DO UPDATE SET {updates} WHERE {changed}",
        "DELETE FROM routes_staging",
        "INSERT INTO import_runs (dataset, source, source_timestamp, started_at, finished_at, row_count, status) "
        f"VALUES ({sql_literal(DATASET)}, {sql_literal(provenance.source)}, "
        f"{sql_literal(provenance.source_timestamp)}, {sql_literal(provenance.started_at)}, "
        "strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), (SELECT count(*) FROM routes), 'succeeded')",
    ]


def _slug_alias_statements(now: str) -> list[str]:
    """Runs before any routes change, so routes still holds the previous run's slugs."""
    return [
        "INSERT INTO route_slug_aliases (old_slug, route_id, created_at) "
        "SELECT routes.slug, routes.id, " + now + " FROM routes JOIN routes_staging USING (id) "
        "WHERE routes_staging.slug <> routes.slug "
        "ON CONFLICT (old_slug) DO UPDATE SET route_id = excluded.route_id, created_at = excluded.created_at",
        "UPDATE route_slug_aliases SET route_id = "
        "(SELECT route_aliases.new_id FROM route_aliases WHERE route_aliases.old_id = route_slug_aliases.route_id) "
        "WHERE route_id IN (SELECT old_id FROM route_aliases)",
        "DELETE FROM route_slug_aliases WHERE old_slug IN (SELECT slug FROM routes_staging) "
        "OR route_id NOT IN (SELECT id FROM routes_staging)",
    ]


def sql_literal(value) -> str:
    if value is None:
        return "NULL"
    if isinstance(value, bool):
        return str(int(value))
    if isinstance(value, int):
        return str(value)
    if isinstance(value, float):
        if not math.isfinite(value):
            raise ValueError(f"Can't store {value} in D1")
        return repr(value)
    if isinstance(value, str):
        if "\x00" in value:
            raise ValueError(f"Can't store a NUL character in D1: {value!r}")
        return "'" + value.replace("'", "''") + "'"
    raise TypeError(f"No SQL literal for {type(value).__name__}")


def _values(row: RouteRow) -> str:
    return ", ".join(sql_literal(value) for value in row.values())
