"""The import is scheduled daily: it runs every day while a first load is catching up, and weekly once it has."""

from datetime import UTC, datetime

from hiking_places.schedule import latest_run_of, why_due
from tests.sqlite_database import SqlitePlacesDatabase

SOURCE = "geofabrik:europe/united-kingdom + geofabrik:europe/portugal"
US_SOURCE = "geofabrik:north-america/us/california + geofabrik:north-america/us/oregon"
NOW = datetime(2027, 1, 10, 4, 17, tzinfo=UTC)


def latest(status="succeeded", finished_at="2027-01-09T04:40:00Z", source=SOURCE) -> dict:
    return {"source": source, "status": status, "finished_at": finished_at}


def test_the_first_import_is_due():
    assert why_due(None, NOW) == "no import of these extracts has run yet"


def test_an_import_that_stopped_at_its_budget_carries_on_the_next_day():
    assert why_due(latest(status="partial"), NOW) == "the last import stopped at its write budget"


def test_once_caught_up_the_next_import_waits_a_week():
    assert why_due(latest(finished_at="2027-01-09T04:40:00Z"), NOW) is None
    assert why_due(latest(finished_at="2027-01-04T04:40:00Z"), NOW) is None  # 5 days 23 hours
    assert why_due(latest(finished_at="2027-01-03T04:40:00Z"), NOW).endswith("a week ago")


def test_each_set_of_extracts_keeps_its_own_schedule_and_a_new_one_is_due_at_once(tmp_path):
    database = SqlitePlacesDatabase(tmp_path / "places.sqlite")
    record_run(database, SOURCE, "succeeded", "2027-01-09T04:40:00Z")
    record_run(database, US_SOURCE, "partial", "2027-01-09T05:10:00Z")

    assert why_due(latest_run_of(database, SOURCE), NOW) is None
    assert why_due(latest_run_of(database, US_SOURCE), NOW) == "the last import stopped at its write budget"
    assert why_due(latest_run_of(database, SOURCE + " + geofabrik:europe/ireland"), NOW) == (
        "no import of these extracts has run yet"
    )


def record_run(database: SqlitePlacesDatabase, source: str, status: str, finished_at: str) -> None:
    database.connection.execute(
        "INSERT INTO import_runs (dataset, source, source_timestamp, started_at, finished_at, row_count, status) "
        f"VALUES ('places', '{source}', NULL, '{finished_at}', '{finished_at}', 0, '{status}')"
    )
