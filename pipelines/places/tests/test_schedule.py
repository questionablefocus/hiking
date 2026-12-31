"""The import is scheduled daily: it runs every day while a first load is catching up, and weekly once it has."""

from datetime import UTC, datetime

from hiking_places import cli
from hiking_places.schedule import latest_run_of, why_due
from tests.sqlite_database import SqlitePlacesDatabase

SOURCE = "geofabrik:europe/united-kingdom"
US_SOURCE = "geofabrik:north-america/us/california + geofabrik:north-america/us/oregon"
NOW = datetime(2027, 1, 10, 4, 17, tzinfo=UTC)


def latest(status="succeeded", finished_at="2027-01-09T04:40:00Z", source=SOURCE) -> dict:
    return {"source": source, "status": status, "finished_at": finished_at}


def test_the_first_import_is_due():
    assert why_due(None, NOW)


def test_an_import_that_stopped_at_its_budget_carries_on_the_next_day():
    assert why_due(latest(status="partial"), NOW)


def test_once_caught_up_the_next_import_waits_a_week():
    assert why_due(latest(finished_at="2027-01-09T04:40:00Z"), NOW) is None
    assert why_due(latest(finished_at="2027-01-04T04:40:00Z"), NOW) is None  # 5 days 23 hours
    assert why_due(latest(finished_at="2027-01-03T04:40:00Z"), NOW)


def test_each_set_of_extracts_keeps_its_own_schedule_and_a_new_one_is_due_at_once(tmp_path):
    database = SqlitePlacesDatabase(tmp_path / "places.sqlite")
    record_run(database, SOURCE, "succeeded", "2027-01-09T04:40:00Z")
    record_run(database, US_SOURCE, "partial", "2027-01-09T05:10:00Z")

    assert why_due(latest_run_of(database, SOURCE), NOW) is None
    assert why_due(latest_run_of(database, US_SOURCE), NOW)
    assert why_due(latest_run_of(database, SOURCE + " + geofabrik:europe/ireland"), NOW)


def test_only_if_due_skips_cli_extract_when_caught_up_and_runs_when_partial(tmp_path, monkeypatch):
    database = SqlitePlacesDatabase(tmp_path / "places.sqlite")
    recent = datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")
    record_run(database, SOURCE, "succeeded", recent)
    extracted = []

    monkeypatch.setattr(cli, "places_database", lambda target: database)
    monkeypatch.setattr(cli, "CACHE_DIR", tmp_path)
    monkeypatch.setattr(
        cli,
        "extract_countries",
        lambda countries, **kwargs: (extracted.append([c.code for c in countries]) or [], None),
    )

    cli.main(["--country", "gb", "--target", "local", "--only-if-due", "--dry-run"])
    assert extracted == []

    # A partial run triggers the next scheduled import immediately.
    record_run(database, SOURCE, "partial", recent)
    cli.main(["--country", "gb", "--target", "local", "--only-if-due", "--dry-run"])
    assert extracted == [["gb"]]


def record_run(database: SqlitePlacesDatabase, source: str, status: str, finished_at: str) -> None:
    database.connection.execute(
        "INSERT INTO import_runs (dataset, source, source_timestamp, started_at, finished_at, row_count, status) "
        f"VALUES ('places', '{source}', NULL, '{finished_at}', '{finished_at}', 0, '{status}')"
    )
