"""The import is scheduled daily: it runs every day while a first load is catching up, and weekly once it has."""

from datetime import UTC, datetime

from hiking_places.schedule import why_due

SOURCE = "geofabrik:europe/united-kingdom + geofabrik:europe/portugal"
NOW = datetime(2027, 1, 10, 4, 17, tzinfo=UTC)


def latest(status="succeeded", finished_at="2027-01-09T04:40:00Z", source=SOURCE) -> dict:
    return {"source": source, "status": status, "finished_at": finished_at}


def test_the_first_import_is_due():
    assert why_due(None, SOURCE, NOW) == "no import has run yet"


def test_an_import_that_stopped_at_its_budget_carries_on_the_next_day():
    assert why_due(latest(status="partial"), SOURCE, NOW) == "the last import stopped at its write budget"


def test_once_caught_up_the_next_import_waits_a_week():
    assert why_due(latest(finished_at="2027-01-09T04:40:00Z"), SOURCE, NOW) is None
    assert why_due(latest(finished_at="2027-01-04T04:40:00Z"), SOURCE, NOW) is None  # 5 days 23 hours
    assert why_due(latest(finished_at="2027-01-03T04:40:00Z"), SOURCE, NOW).endswith("a week ago")


def test_adding_a_country_or_an_extract_makes_the_import_due_at_once():
    old_source = "geofabrik:europe/united-kingdom"
    assert why_due(latest(source=old_source), SOURCE, NOW) == "the countries or their extracts have changed"
