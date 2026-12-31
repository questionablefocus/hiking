"""Generated SQL for writing a run's changes to D1 with `wrangler d1 execute --file`.

Values are inlined as SQL literals (no bound parameters), so the D1 limit that matters is statement size: 100 KB.
"""

import json
import math
from collections.abc import Iterable, Iterator
from dataclasses import dataclass

from .place import Place

PLACE_COLUMNS = (
    "id",
    "source",
    "source_ref",
    "category",
    "name",
    "lat",
    "lon",
    "website",
    "attributes",
    "imported_at",
    "source_updated_at",
    "country",
)
# Every column but imported_at, which records when a row last changed rather than anything about the place.
PLACE_DATA_COLUMNS = tuple(column for column in PLACE_COLUMNS if column != "imported_at")
MAX_STATEMENT_BYTES = 90_000  # under D1's 100 KB statement limit, with room to spare
MAX_FILE_BYTES = 10_000_000  # keeps each `wrangler d1 execute --file` import small and quick to retry


DATASET = "places"  # the import_runs.dataset value; routes record their runs in core

type SqlValue = str | float | None


@dataclass(frozen=True)
class ImportRun:
    source: str
    source_timestamp: str | None
    started_at: str
    countries: tuple[str, ...]  # the run owns these countries' rows: it reads, diffs and deletes only them


@dataclass(frozen=True)
class RunOutcome:
    """What import_runs records about how a run left the places table."""

    status: str  # succeeded, or partial when the write budget left changes for the next run
    row_count: int  # places after the run, worked out from the diff (COUNT(*) would read every row)
    pending_changes: int


def stored_values(place: Place) -> dict[str, SqlValue]:
    """The place's PLACE_DATA_COLUMNS, exactly as they will be stored."""
    values: dict[str, SqlValue] = {
        "id": place.id,
        "source": place.source,
        "source_ref": place.source_ref,
        "category": place.category,
        "name": place.name,
        "lat": place.lat,
        "lon": place.lon,
        "website": place.website,
        "attributes": json.dumps(place.attributes, ensure_ascii=False, separators=(",", ":")),
        "source_updated_at": place.source_updated_at,
        "country": place.country,
    }
    return {column: _storable(value) for column, value in values.items()}


def select_places_page_sql(countries: Iterable[str], after_id: str | None, page_size: int) -> str:
    """One page of the live places of these countries, in id order, without imported_at (which the diff ignores)."""
    columns = ", ".join(PLACE_DATA_COLUMNS)
    conditions = [f"country IN ({', '.join(sql_literal(country) for country in sorted(countries))})"]
    if after_id is not None:
        conditions.append(f"id > {sql_literal(after_id)}")
    return f"SELECT {columns} FROM places WHERE {' AND '.join(conditions)} ORDER BY id LIMIT {page_size}"


def change_scripts(deletes: list[str], upserts: list[Place], run: ImportRun, outcome: RunOutcome) -> list[str]:
    """SQL scripts that delete `deletes`, insert or update `upserts`, then record the run, each under MAX_FILE_BYTES.

    The run is recorded by the last statement of the last script, so a load that fails part-way leaves no run behind.
    """
    statements = [
        *_delete_statements(deletes),
        *_upsert_statements(upserts, imported_at=run.started_at),
        _record_run_statement(run, outcome),
    ]
    return ["\n".join(batch) + "\n" for batch in _batches_by_size(statements, MAX_FILE_BYTES, separator_bytes=1)]


def _delete_statements(ids: list[str]) -> Iterator[str]:
    prefix, suffix = "DELETE FROM places WHERE id IN (", ");"
    room = MAX_STATEMENT_BYTES - _utf8_length(prefix + suffix)
    for batch in _batches_by_size((sql_literal(id) for id in ids), room, separator_bytes=2):
        yield prefix + ", ".join(batch) + suffix


def _upsert_statements(places: list[Place], imported_at: str) -> Iterator[str]:
    prefix = f"INSERT INTO places ({', '.join(PLACE_COLUMNS)}) VALUES\n"
    updates = ", ".join(f"{column} = excluded.{column}" for column in PLACE_COLUMNS if column != "id")
    suffix = f"\nON CONFLICT (id) DO UPDATE SET {updates} WHERE places.country = excluded.country;"
    rows = (_rowsql_literal(stored_values(place) | {"imported_at": imported_at}) for place in places)
    room = MAX_STATEMENT_BYTES - _utf8_length(prefix + suffix)
    for batch in _batches_by_size(rows, room, separator_bytes=2):
        yield prefix + ",\n".join(batch) + suffix


def _record_run_statement(run: ImportRun, outcome: RunOutcome) -> str:
    return (
        "INSERT INTO import_runs "
        "(dataset, source, source_timestamp, started_at, finished_at, row_count, status, pending_changes) "
        f"VALUES ({sql_literal(DATASET)}, {sql_literal(run.source)}, {sql_literal(run.source_timestamp)}, "
        f"{sql_literal(run.started_at)}, strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), "
        f"{outcome.row_count}, {sql_literal(outcome.status)}, {outcome.pending_changes});"
    )


def _batches_by_size(items: Iterable[str], max_bytes: int, separator_bytes: int) -> Iterator[list[str]]:
    """Consecutive runs of items whose UTF-8 size, plus separators between them, stays within max_bytes."""
    batch: list[str] = []
    batch_bytes = 0
    for item in items:
        item_bytes = _utf8_length(item)
        if item_bytes > max_bytes:
            raise ValueError(f"A single SQL item is {item_bytes} bytes, over the {max_bytes}-byte limit")
        added_bytes = item_bytes + (separator_bytes if batch else 0)
        if batch and batch_bytes + added_bytes > max_bytes:
            yield batch
            batch, batch_bytes = [], 0
            added_bytes = item_bytes
        batch.append(item)
        batch_bytes += added_bytes
    if batch:
        yield batch


def _rowsql_literal(values: dict[str, SqlValue]) -> str:
    return "(" + ", ".join(sql_literal(values[column]) for column in PLACE_COLUMNS) + ")"


def _storable(value: SqlValue) -> SqlValue:
    """SQLite TEXT can't hold a NUL inlined in a literal, so it's dropped before storing (and before comparing)."""
    return value.replace("\x00", "") if isinstance(value, str) else value


def sql_literal(value: SqlValue) -> str:
    if value is None:
        return "NULL"
    if isinstance(value, float):
        if not math.isfinite(value):
            raise ValueError(f"Can't store {value} in D1")
        return repr(value)
    return "'" + _storable(value).replace("'", "''") + "'"


def _utf8_length(text: str) -> int:
    return len(text.encode())
