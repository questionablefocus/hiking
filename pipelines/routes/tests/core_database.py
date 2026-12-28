"""An in-memory SQLite database with the real migrations/core applied: the schema D1 has."""

import sqlite3
from pathlib import Path

MIGRATIONS = sorted((Path(__file__).parents[3] / "migrations" / "core").glob("*.sql"))


def migrated_core_database() -> sqlite3.Connection:
    connection = sqlite3.connect(":memory:")
    connection.row_factory = sqlite3.Row
    for migration in MIGRATIONS:
        connection.executescript(migration.read_text())
    return connection
