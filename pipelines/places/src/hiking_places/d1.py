"""The D1 database a run writes to, driven through Wrangler from the repo root (where wrangler.jsonc lives)."""

import json
import subprocess
from enum import StrEnum
from pathlib import Path
from typing import Protocol

from .countries import Country

REPO_ROOT = Path(__file__).resolve().parents[4]


class Target(StrEnum):
    LOCAL = "local"
    PREVIEW = "preview"
    PRODUCTION = "production"


class PlacesDatabase(Protocol):
    def execute_file(self, path: Path) -> int | None:
        """Run a SQL file, returning the rows written D1 reports for it, where it reports them (remote only)."""
        ...

    def query(self, sql: str) -> list[dict]: ...


class WranglerD1:
    def __init__(self, database: str, remote: bool):
        self.database = database
        self.location_flag = "--remote" if remote else "--local"

    def __str__(self) -> str:
        return f"{self.database} ({self.location_flag.removeprefix('--')})"

    def execute_file(self, path: Path) -> int | None:
        return _rows_written_reported(self._wrangler("--file", str(path.resolve()), "--json"))

    def query(self, sql: str) -> list[dict]:
        return json.loads(self._wrangler("--command", sql, "--json"))[0]["results"]

    def _wrangler(self, *arguments: str) -> str:
        """Run `wrangler d1 execute`, returning its output. Wrangler is only shown if it fails: on success its output
        is a page of per-statement JSON."""
        command = ["pnpm", "exec", "wrangler", "d1", "execute", self.database, self.location_flag, "--yes", *arguments]
        completed = subprocess.run(command, cwd=REPO_ROOT, text=True, capture_output=True)
        if completed.returncode != 0:
            print(completed.stdout[-5000:], completed.stderr[-5000:], sep="\n")
            completed.check_returncode()
        return completed.stdout


def _rows_written_reported(wrangler_output: str) -> int | None:
    """A remote file import reports one summary row, with "Rows written". Local runs report each statement instead.
    The file has already run by now, so output that can't be read is ignored rather than failing the run."""
    try:
        output = json.loads(wrangler_output)
    except json.JSONDecodeError:
        return None
    first_results = output[0].get("results") if output else None
    return first_results[0].get("Rows written") if first_results else None


def places_database(country: Country, target: Target) -> WranglerD1:
    """Production and preview names match wrangler.jsonc. Local uses the binding, so Wrangler finds its local state."""
    match target:
        case Target.LOCAL:
            return WranglerD1(f"PLACES_{country.code.upper()}_DB", remote=False)
        case Target.PREVIEW:
            return WranglerD1(f"hiking-preview-places-{country.code}", remote=True)
        case Target.PRODUCTION:
            return WranglerD1(f"hiking-places-{country.code}", remote=True)
