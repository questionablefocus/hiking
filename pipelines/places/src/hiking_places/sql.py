"""Generated SQL for loading places into D1 with `wrangler d1 execute --file`.

Values are inlined as SQL literals (no bound parameters), so the D1 limit that matters is statement size: 100 KB.
"""

import json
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
)
MAX_STATEMENT_BYTES = 90_000  # under D1's 100 KB statement limit, with room to spare
MAX_FILE_BYTES = 10_000_000  # keeps each `wrangler d1 execute --file` import small and quick to retry


DATASET = "places"  # the import_runs.dataset value; routes record their runs in core


@dataclass(frozen=True)
class ImportRun:
    source: str
    source_timestamp: str | None
    started_at: str


def staging_load_scripts(places: list[Place], imported_at: str) -> list[str]:
    """SQL scripts that empty places_staging and fill it with `places`, each under MAX_FILE_BYTES."""
    insert_prefix = f"INSERT INTO places_staging ({', '.join(PLACE_COLUMNS)}) VALUES\n"
    rows = (_row_literal(place, imported_at) for place in places)
    inserts = (
        insert_prefix + ",\n".join(batch) + ";"
        for batch in _batches_by_size(rows, MAX_STATEMENT_BYTES - _utf8_length(insert_prefix), separator_bytes=2)
    )
    statements = ["DELETE FROM places_staging;", *inserts]
    return ["\n".join(batch) + "\n" for batch in _batches_by_size(statements, MAX_FILE_BYTES, separator_bytes=1)]


def swap_in_staging_script(run: ImportRun) -> str:
    """Upsert the staged run into places, drop places it didn't see, and record the run."""
    columns = ", ".join(PLACE_COLUMNS)
    updates = ", ".join(f"{column} = excluded.{column}" for column in PLACE_COLUMNS if column != "id")
    record_run = (
        "INSERT INTO import_runs (dataset, source, source_timestamp, started_at, finished_at, row_count, status) "
        f"VALUES ({_literal(DATASET)}, {_literal(run.source)}, {_literal(run.source_timestamp)}, "
        f"{_literal(run.started_at)}, strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), "
        "(SELECT COUNT(*) FROM places), 'succeeded');"
    )
    return "\n".join(
        [
            # "WHERE true" stops SQLite reading ON CONFLICT as part of the SELECT's join syntax.
            f"INSERT INTO places ({columns}) SELECT {columns} FROM places_staging WHERE true "
            f"ON CONFLICT (id) DO UPDATE SET {updates};",
            "DELETE FROM places WHERE id NOT IN (SELECT id FROM places_staging);",
            "DELETE FROM places_staging;",
            record_run,
            "",
        ]
    )


def _batches_by_size(items: Iterable[str], max_bytes: int, separator_bytes: int) -> Iterator[list[str]]:
    """Consecutive runs of items whose UTF-8 size, plus a separator after each, stays within max_bytes."""
    batch: list[str] = []
    batch_bytes = 0
    for item in items:
        item_bytes = _utf8_length(item) + separator_bytes
        if batch and batch_bytes + item_bytes > max_bytes:
            yield batch
            batch, batch_bytes = [], 0
        batch.append(item)
        batch_bytes += item_bytes
    if batch:
        yield batch


def _row_literal(place: Place, imported_at: str) -> str:
    values = (
        place.id,
        place.source,
        place.source_ref,
        place.category,
        place.name,
        place.lat,
        place.lon,
        place.website,
        json.dumps(place.attributes, ensure_ascii=False, separators=(",", ":")),
        imported_at,
        place.source_updated_at,
    )
    return "(" + ", ".join(_literal(value) for value in values) + ")"


def _literal(value: str | float | None) -> str:
    if value is None:
        return "NULL"
    if isinstance(value, float):
        return repr(value)
    return "'" + value.replace("\x00", "").replace("'", "''") + "'"


def _utf8_length(text: str) -> int:
    return len(text.encode())
