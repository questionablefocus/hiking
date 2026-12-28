"""Load a run's places into a places database without leaving the live table half-empty."""

from pathlib import Path

from .d1 import PlacesDatabase
from .place import Place
from .sql import ImportRun, staging_load_scripts, swap_in_staging_script

# A run that would shrink the live table below this share of its current size is refused, since that is far more
# likely to be a broken extract than half the country's pubs closing in a week.
MIN_SHARE_OF_LIVE_ROWS = 0.8


class LoadRefusedError(Exception):
    pass


def load_places(
    database: PlacesDatabase, places: list[Place], run: ImportRun, work_dir: Path, allow_shrink: bool = False
) -> dict[str, int]:
    """Stage the run, check it arrived whole, swap it in, and return the live counts by category."""
    stage_places(database, places, run, work_dir)
    check_run_can_replace_live_places(database, expected_rows=len(places), allow_shrink=allow_shrink)
    database.execute_file(_write(work_dir / "swap.sql", swap_in_staging_script(run)))
    rows = database.query("SELECT category, COUNT(*) AS places FROM places GROUP BY category")
    return {row["category"]: row["places"] for row in rows}


def stage_places(database: PlacesDatabase, places: list[Place], run: ImportRun, work_dir: Path) -> None:
    scripts = staging_load_scripts(places, imported_at=run.started_at)
    for number, script in enumerate(scripts, start=1):
        print(f"Staging part {number} of {len(scripts)}")
        database.execute_file(_write(work_dir / f"staging-{number:03}.sql", script))


def check_run_can_replace_live_places(database: PlacesDatabase, expected_rows: int, allow_shrink: bool) -> None:
    staged_rows = _count(database, "places_staging")
    if staged_rows != expected_rows:
        raise LoadRefusedError(f"places_staging has {staged_rows} rows, expected {expected_rows}. Not swapping in.")
    live_rows = _count(database, "places")
    if not allow_shrink and staged_rows < MIN_SHARE_OF_LIVE_ROWS * live_rows:
        raise LoadRefusedError(
            f"This run has {staged_rows} places but the live table has {live_rows}. "
            "Not swapping in; rerun with --allow-shrink if the drop is expected."
        )


def _count(database: PlacesDatabase, table: str) -> int:
    return database.query(f"SELECT COUNT(*) AS n FROM {table}")[0]["n"]


def _write(path: Path, script: str) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(script, encoding="utf-8")
    return path
