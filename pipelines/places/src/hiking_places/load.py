"""Load a run into a places database by writing only what changed since the live data, within a write budget."""

from collections import Counter
from collections.abc import Iterable
from dataclasses import dataclass, field
from pathlib import Path

from .countries import COUNTRIES
from .d1 import PlacesDatabase
from .diff import ROWS_WRITTEN_PER_CHANGE, PlacesDiff, diff_places, within_budget
from .place import Place
from .sql import ImportRun, RunOutcome, change_scripts, select_places_page_sql

DEFAULT_MAX_ROWS_WRITTEN = 40_000
# A run that would delete more than this share of the live places is refused, since that is far more likely to be a
# broken extract than a fifth of the country's pubs closing overnight.
MAX_SHARE_OF_LIVE_ROWS_DELETED = 0.2
LIVE_ROWS_PAGE_SIZE = 10_000


class LoadRefusedError(Exception):
    pass


@dataclass(frozen=True)
class LoadReport:
    live_by_category: Counter  # places in D1 before the run
    diff: PlacesDiff  # every change the run found
    applied: PlacesDiff  # the changes that fit the budget: written, or on a dry run the ones that would be
    dry_run: bool
    live_by_country: Counter = field(default_factory=Counter)
    deleted_by_country: Counter = field(default_factory=Counter)

    @property
    def live_rows(self) -> int:
        return self.live_by_category.total()

    @property
    def pending_changes(self) -> int:
        return self.diff.changes - self.applied.changes

    @property
    def status(self) -> str:
        """The import_runs status: partial when the budget left changes for the next run."""
        return "partial" if self.pending_changes else "succeeded"

    @property
    def outcome(self) -> RunOutcome:
        rows_after = self.live_rows - len(self.applied.deletes) + len(self.applied.inserts)
        return RunOutcome(status=self.status, row_count=rows_after, pending_changes=self.pending_changes)

    @property
    def shrinking_countries(self) -> list[tuple[str, int, int]]:
        """(country, deleted, live) for each country deleting over MAX_SHARE_OF_LIVE_ROWS_DELETED of its live rows."""
        return [
            (country, deleted, live)
            for country, live in sorted(self.live_by_country.items())
            if (deleted := self.deleted_by_country[country]) > MAX_SHARE_OF_LIVE_ROWS_DELETED * live
        ]

    @property
    def deletes_too_many_live_places(self) -> bool:
        return bool(self.shrinking_countries)


def load_places(
    database: PlacesDatabase,
    places: list[Place],
    run: ImportRun,
    work_dir: Path,
    max_rows_written: int = DEFAULT_MAX_ROWS_WRITTEN,
    allow_shrink: bool = False,
    dry_run: bool = False,
) -> LoadReport:
    """Diff the run against the live places of its countries, write as much of it as the budget allows, and record
    the run. Other countries' places are never read, changed or deleted."""
    stray = {place.country for place in places} - set(run.countries)
    if stray:
        raise ValueError(f"The run has places in {sorted(stray)}, outside its countries {list(run.countries)}")
    live_rows = read_live_places(database, run.countries)
    diff = diff_places(places, live_rows, rows_written_per_change(run.countries))
    report = LoadReport(
        live_by_category=Counter(row["category"] for row in live_rows.values()),
        diff=diff,
        applied=within_budget(diff, max_rows_written),
        dry_run=dry_run,
        live_by_country=Counter(row["country"] for row in live_rows.values()),
        deleted_by_country=Counter(live_rows[place_id]["country"] for place_id in diff.deletes),
    )
    if dry_run:
        return report
    if report.deletes_too_many_live_places and not allow_shrink:
        details = ", ".join(
            f"{country} ({deleted:,} of {live:,})" for country, deleted, live in report.shrinking_countries
        )
        raise LoadRefusedError(
            f"This run would delete over {MAX_SHARE_OF_LIVE_ROWS_DELETED:.0%} of live places in {details}. "
            "Not loading it; rerun with --allow-shrink if the drop is expected."
        )
    applied = report.applied
    upserts = [*applied.updates, *applied.inserts]
    write_scripts(database, change_scripts(applied.deletes, upserts, run, report.outcome), work_dir)
    return report


def rows_written_per_change(countries: Iterable[str]) -> int:
    """A run's changes also write an entry in its countries' own partial index, if they have one."""
    has_own_index = any(COUNTRIES[code].own_index for code in countries if code in COUNTRIES)
    return ROWS_WRITTEN_PER_CHANGE + (1 if has_own_index else 0)


def read_live_places(database: PlacesDatabase, countries: Iterable[str]) -> dict[str, dict]:
    """Every live place of these countries by id, read a page at a time in id order."""
    rows: dict[str, dict] = {}
    after_id = None
    while page := database.query(select_places_page_sql(countries, after_id, LIVE_ROWS_PAGE_SIZE)):
        rows.update((row["id"], row) for row in page)
        after_id = page[-1]["id"]
        if len(page) < LIVE_ROWS_PAGE_SIZE:
            break
    return rows


def write_scripts(database: PlacesDatabase, scripts: list[str], work_dir: Path) -> None:
    """Run the scripts in order, keeping them in work_dir (in place of the previous run's) for inspection."""
    work_dir.mkdir(parents=True, exist_ok=True)
    for previous_script in work_dir.glob("*.sql"):
        previous_script.unlink()
    for number, script in enumerate(scripts, start=1):
        print(f"Writing part {number} of {len(scripts)}")
        path = work_dir / f"changes-{number:03}.sql"
        path.write_text(script, encoding="utf-8")
        rows_written = database.execute_file(path)
        if rows_written is not None:
            print(f"D1 reports {rows_written:,} rows written")
