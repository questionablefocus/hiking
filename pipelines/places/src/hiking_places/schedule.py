"""Whether a scheduled import is due: daily while a first load is still catching up, weekly once it has.

The workflow runs every day. A run that hit its write budget is recorded as `partial`, so the next day's run
carries on. Once a run has written everything (`succeeded`), the next is due a week later, unless the countries
or their extracts change, which shows as a different `source`.
"""

from datetime import datetime, timedelta

from .sql import DATASET

CAUGHT_UP_INTERVAL = timedelta(days=6)  # weekly: a daily schedule a little under 7 days later is the 7th day's run

LATEST_RUN_SQL = (
    f"SELECT source, status, finished_at FROM import_runs WHERE dataset = '{DATASET}' ORDER BY finished_at DESC LIMIT 1"
)


def why_due(latest_run: dict | None, source: str, now: datetime) -> str | None:
    """Why an import should run now, or None if the places are caught up and the weekly run isn't due yet."""
    if latest_run is None:
        return "no import has run yet"
    if latest_run["status"] != "succeeded":
        return "the last import stopped at its write budget"
    if latest_run["source"] != source:
        return "the countries or their extracts have changed"
    finished_at = datetime.fromisoformat(latest_run["finished_at"])
    if now - finished_at >= CAUGHT_UP_INTERVAL:
        return f"the last full import finished {latest_run['finished_at']}, a week ago"
    return None
