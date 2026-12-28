from datetime import UTC, datetime


def utc_iso(moment: datetime | None) -> str | None:
    """ISO 8601 in UTC with a trailing Z, e.g. 2026-12-28T14:40:00Z."""
    if moment is None:
        return None
    return moment.astimezone(UTC).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def now_utc_iso() -> str:
    return utc_iso(datetime.now(UTC))
