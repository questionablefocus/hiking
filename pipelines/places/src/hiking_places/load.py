"""Load a run into a places database by writing only what changed since the live data, within a write budget."""

from collections import Counter
from dataclasses import dataclass
from pathlib import Path

from .d1 import PlacesDatabase
from .diff import PlacesDiff, diff_places, within_budget
from .place import Place
from .sql import ImportRun, change_scripts, select_places_page_sql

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
    applied: PlacesDiff  # the changes written (none on a dry run)
    status: str  # what import_runs records: succeeded, partial, or dry-run when nothing was written

    @property
    def live_rows(self) -> int:
        return self.live_by_category.total()

    @property
    def pending_changes(self) -> int:
        return self.diff.changes - self.applied.changes


def load_places(
    database: PlacesDatabase,
    places: list[Place],
    run: ImportRun,
    work_dir: Path,
    max_rows_written: int = DEFAULT_MAX_ROWS_WRITTEN,
    allow_shrink: bool = False,
    dry_run: bool = False,
) -> LoadReport:
    """Diff the run against the live places, write as much of it as the budget allows, and record the run."""
    live_rows = read_live_places(database)
    diff = diff_places(places, live_rows)
    live_by_category = Counter(row["category"] for row in live_rows.values())
    if dry_run:
        return LoadReport(live_by_category, diff=diff, applied=within_budget(diff, 0), status="dry-run")

    check_deletes_are_plausible(diff, live_rows=len(live_rows), allow_shrink=allow_shrink)
    applied = within_budget(diff, max_rows_written)
    pending_changes = diff.changes - applied.changes
    status = "partial" if pending_changes else "succeeded"
    upserts = [*applied.updates, *applied.inserts]
    write_scripts(database, change_scripts(applied.deletes, upserts, run, status, pending_changes), work_dir)
    return LoadReport(live_by_category, diff=diff, applied=applied, status=status)


def read_live_places(database: PlacesDatabase) -> dict[str, dict]:
    """Every live place by id, read a page at a time in id order."""
    rows: dict[str, dict] = {}
    after_id = None
    while page := database.query(select_places_page_sql(after_id, LIVE_ROWS_PAGE_SIZE)):
        rows.update((row["id"], row) for row in page)
        after_id = page[-1]["id"]
        if len(page) < LIVE_ROWS_PAGE_SIZE:
            break
    return rows


def deletes_too_many_live_places(diff: PlacesDiff, live_rows: int) -> bool:
    return len(diff.deletes) > MAX_SHARE_OF_LIVE_ROWS_DELETED * live_rows


def check_deletes_are_plausible(diff: PlacesDiff, live_rows: int, allow_shrink: bool) -> None:
    if not allow_shrink and deletes_too_many_live_places(diff, live_rows):
        raise LoadRefusedError(
            f"This run would delete {len(diff.deletes):,} of the {live_rows:,} live places. "
            "Not loading it; rerun with --allow-shrink if the drop is expected."
        )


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
