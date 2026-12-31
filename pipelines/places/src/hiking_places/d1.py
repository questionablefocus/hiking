"""The D1 database a run writes to, driven through Wrangler from the repo root (where wrangler.jsonc lives)."""

import json
import subprocess
from enum import StrEnum
from pathlib import Path
from typing import Protocol

from .http_fetch import with_retries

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
        return with_retries(
            lambda: _wrangler_json(self._wrangler("--command", sql, "--json"))[0]["results"],
            f"wrangler d1 query on {self}",
        )

    def _wrangler(self, *arguments: str) -> str:
        """Run `wrangler d1 execute`, returning its output. Wrangler is only shown if it fails: on success its output
        is a page of per-statement JSON."""
        command = ["pnpm", "exec", "wrangler", "d1", "execute", self.database, self.location_flag, "--yes", *arguments]
        completed = subprocess.run(command, cwd=REPO_ROOT, text=True, capture_output=True)
        if completed.returncode != 0:
            print(completed.stdout[-5000:], completed.stderr[-5000:], sep="\n")
            completed.check_returncode()
        return completed.stdout


def _wrangler_json(wrangler_output: str) -> list[dict]:
    """The JSON in Wrangler's output. When stdout isn't a terminal (as in CI), a remote file import first prints its
    progress there too ("├ Checking if file needs uploading", "│ 🌀 Uploading complete."), so the JSON is the rest of
    the output from the line that opens it."""
    lines = wrangler_output.splitlines()
    json_start = next((index for index, line in enumerate(lines) if line.lstrip().startswith("[")), len(lines))
    return json.loads("\n".join(lines[json_start:]))


def _rows_written_reported(wrangler_output: str) -> int | None:
    """A remote file import reports one summary row, with "Rows written". Local runs report each statement instead.
    The file has already run by now, so output that can't be read is reported rather than failing the run."""
    try:
        output = _wrangler_json(wrangler_output)
    except json.JSONDecodeError:
        print(f"Couldn't read the rows written from Wrangler's output, which began:\n{wrangler_output[:500]}")
        return None
    first_results = output[0].get("results") if output else None
    return first_results[0].get("Rows written") if first_results else None


def places_database(target: Target) -> WranglerD1:
    """Every country's places share one database (decision 2026-12-29: D1's free plan allows 10 databases). Its name
    says gb because the UK came first. Production and preview names match wrangler.jsonc; local uses the binding,
    so Wrangler finds its local state."""
    match target:
        case Target.LOCAL:
            return WranglerD1("PLACES_GB_DB", remote=False)
        case Target.PREVIEW:
            return WranglerD1("hiking-preview-places-gb", remote=True)
        case Target.PRODUCTION:
            return WranglerD1("hiking-places-gb", remote=True)
