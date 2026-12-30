"""Whether a scheduled import is due: daily while a first load is still catching up, weekly once it has.

The workflow runs every day. A run that hit its write budget is recorded as `partial`, so the next day's run
carries on. Once a run has written everything (`succeeded`), the next is due a week later. Each set of extracts
(a run's `source`) has its own schedule: the UK and Europe's run and the US trails' run are separate jobs, and a new
country or extract is a new source, due at once.
"""

from datetime import datetime, timedelta

from .d1 import PlacesDatabase
from .sql import DATASET, sql_literal

CAUGHT_UP_INTERVAL = timedelta(days=6)  # weekly: a daily schedule a little under 7 days later is the 7th day's run


def latest_run_of(database: PlacesDatabase, source: str) -> dict | None:
    """The latest recorded run of these extracts, if any."""
    rows = database.query(
        "SELECT source, status, finished_at FROM import_runs "
        f"WHERE dataset = {sql_literal(DATASET)} AND source = {sql_literal(source)} ORDER BY finished_at DESC LIMIT 1"
    )
    return rows[0] if rows else None


def why_due(latest_run: dict | None, now: datetime) -> str | None:
    """Why an import should run now, given the latest run of its extracts, or None if they're caught up and the
    weekly run isn't due yet."""
    if latest_run is None:
        return "no import of these extracts has run yet"
    if latest_run["status"] != "succeeded":
        return "the last import stopped at its write budget"
    finished_at = datetime.fromisoformat(latest_run["finished_at"])
    if now - finished_at >= CAUGHT_UP_INTERVAL:
        return f"the last full import finished {latest_run['finished_at']}, a week ago"
    return None
