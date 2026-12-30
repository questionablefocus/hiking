"""The SQL that loads a run's changes into core.routes, for `wrangler d1 execute --file`.

The changes come from d1_diff (only real inserts, updates and deletes, in budgeted units). The file ends by
recording the run in import_runs: `succeeded` when nothing is left, or `partial` with the number of row changes
still pending, which the next run picks up. Each statement is checked against D1's 100 KB statement limit.
"""

from collections.abc import Mapping
from dataclasses import dataclass
from pathlib import Path

from .d1_diff import ChangeUnit, LiveState, plan_changes, select_within_budget
from .d1_sql import sql_literal
from .route_rows import RouteRow

MAX_STATEMENT_BYTES = 100_000
DATASET = "routes"
DEFAULT_MAX_ROWS_WRITTEN = 20_000


@dataclass(frozen=True)
class Provenance:
    """What a run was built from, recorded in import_runs once the load succeeds."""

    source: str
    source_timestamp: str | None
    started_at: str


@dataclass(frozen=True)
class ImportBatch:
    applied: list[ChangeUnit]
    pending: list[ChangeUnit]
    statements: list[str]

    @property
    def status(self) -> str:
        return "partial" if self.pending else "succeeded"


def prepare_import(
    live: LiveState,
    rows: list[RouteRow],
    provenance: Provenance,
    max_rows_written: int = DEFAULT_MAX_ROWS_WRITTEN,
    merged_into: Mapping[str, str] | None = None,
) -> ImportBatch:
    changes = plan_changes(live, rows, provenance.started_at, merged_into)
    applied, pending = select_within_budget(changes, max_rows_written)
    status = "partial" if pending else "succeeded"
    pending_changes = sum(unit.row_changes for unit in pending)
    record_run = (
        "INSERT INTO import_runs "
        "(dataset, source, source_timestamp, started_at, finished_at, row_count, status, pending_changes) VALUES ("
        f"{sql_literal(DATASET)}, {sql_literal(provenance.source)}, {sql_literal(provenance.source_timestamp)}, "
        f"{sql_literal(provenance.started_at)}, strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), "
        f"(SELECT count(*) FROM routes), {sql_literal(status)}, {pending_changes})"
    )
    statements = [statement for unit in applied for statement in unit.statements] + [record_run]
    return ImportBatch(applied, pending, statements)


def write_import_sql(batch: ImportBatch, path: Path) -> Path:
    for statement in batch.statements:
        size = len(statement.encode())
        if size >= MAX_STATEMENT_BYTES:
            raise ValueError(f"A statement is {size} bytes, over D1's {MAX_STATEMENT_BYTES}: {statement[:120]}…")
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("".join(f"{statement};\n" for statement in batch.statements))
    return path
