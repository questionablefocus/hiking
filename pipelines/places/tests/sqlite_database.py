"""A stand-in for a D1 places database: SQLite with the real places-gb migrations applied, enforcing D1's limits."""

import sqlite3
from pathlib import Path

from hiking_places.d1 import REPO_ROOT

PLACES_MIGRATIONS = REPO_ROOT / "migrations" / "places-gb"
D1_MAX_STATEMENT_BYTES = 100_000


class SqlitePlacesDatabase:
    def __init__(self, path: Path):
        self.connection = sqlite3.connect(path, isolation_level=None)
        self.connection.row_factory = sqlite3.Row
        self.executed_files: list[str] = []
        for migration in sorted(PLACES_MIGRATIONS.glob("*.sql")):
            self.connection.executescript(migration.read_text(encoding="utf-8"))

    def execute_file(self, path: Path) -> None:  # SQLite doesn't count rows written the way D1 does
        script = path.read_text(encoding="utf-8")
        for statement in _statements(script):
            if len(statement.encode()) > D1_MAX_STATEMENT_BYTES:
                raise ValueError(f"{path.name} has a statement over D1's 100 KB limit")
        self.executed_files.append(path.name)
        self.connection.executescript(script)

    @property
    def rows_changed(self) -> int:
        """Rows inserted, updated or deleted since the database was created."""
        return self.connection.total_changes

    def query(self, sql: str) -> list[dict]:
        return [dict(row) for row in self.connection.execute(sql)]


def _statements(script: str) -> list[str]:
    statements, current = [], ""
    for line in script.splitlines(keepends=True):
        current += line
        if sqlite3.complete_statement(current):
            statements.append(current)
            current = ""
    return statements
