"""Loading a run with Wrangler: only real changes are written, within a budget, objects before rows.

Wrangler is replaced by a fake that runs D1 commands against SQLite with the real migrations/core and keeps R2
objects in memory, so the whole publish step runs as it would against Cloudflare.
"""

import json
from dataclasses import replace
from pathlib import Path

import pytest

from hiking_routes import publish as publishing
from hiking_routes.d1_diff import LiveState
from hiking_routes.overview import CURRENT_OVERVIEW_KEY
from hiking_routes.publish import MANIFEST_KEY, RunToPublish

from .core_database import migrated_core_database
from .dem_fixtures import write_dem
from .osm_fixtures import ROUTE_ID, configured_route
from .run_fixtures import build_test_run, osm_for_test_way, rename_relation


class FakeCloudflare:
    def __init__(self):
        self.database = migrated_core_database()
        self.bucket: dict[str, bytes] = {}
        self.events: list[str] = []

    def wrangler(self, *arguments: str, capture: bool = False) -> str:
        if arguments[:2] == ("d1", "execute") and "--command" in arguments:
            sql = arguments[arguments.index("--command") + 1]
            return json.dumps([{"results": [dict(row) for row in self.database.execute(sql)]}])
        if arguments[:2] == ("d1", "execute") and "--file" in arguments:
            self.events.append("load rows")
            self.database.executescript(Path(arguments[arguments.index("--file") + 1]).read_text())
            return "Executed"
        command, key = arguments[2], arguments[3].split("/", 1)[1]
        if command == "put":
            self.bucket[key] = Path(arguments[arguments.index("--file") + 1]).read_bytes()
            self.events.append(f"put {key}")
            return ""
        if command == "get":
            if key not in self.bucket:
                raise RuntimeError("The specified key does not exist.")
            return self.bucket[key].decode()
        if command == "delete":
            self.bucket.pop(key)
            self.events.append(f"delete {key}")
            return ""
        raise AssertionError(arguments)

    def puts(self) -> list[str]:
        return sorted(event.removeprefix("put ") for event in self.events if event.startswith("put "))

    def import_runs(self) -> list[dict]:
        return [
            dict(row) for row in self.database.execute("SELECT status, pending_changes FROM import_runs ORDER BY id")
        ]

    def route_ids(self) -> set[str]:
        return {row["id"] for row in self.database.execute("SELECT id FROM routes")}


@pytest.fixture
def cloudflare(monkeypatch):
    fake = FakeCloudflare()
    monkeypatch.setattr(publishing, "_wrangler", fake.wrangler)
    return fake


@pytest.fixture
def sampler(tmp_path):
    return write_dem(tmp_path / "dem.tif", lambda lons: 100 + 10_000 * lons)


def publish(cloudflare, tmp_path, sampler, osm, imported_at="2026-12-28T12:00:00Z", routes=None, **options):
    cloudflare.events.clear()
    output, files = build_test_run(osm, tmp_path, sampler, routes=routes, imported_at=imported_at)
    run = RunToPublish(output.rows, output.objects, files.objects_root, output.provenance, ("gb",))
    options.setdefault("max_rows_written", 20_000)
    return publishing.publish(publishing.TARGETS["preview"], run, tmp_path / "work", **options)


def test_a_first_run_uploads_every_object_before_loading_every_row(cloudflare, tmp_path, sampler):
    batch = publish(cloudflare, tmp_path, sampler, osm_for_test_way())

    assert batch.status == "succeeded"
    assert len(cloudflare.route_ids()) == 4
    # Two objects per row, the manifest, and the overview's three files and its pointer.
    assert len(cloudflare.puts()) == 4 * 2 + 1 + 4
    assert cloudflare.events.index("load rows") > cloudflare.events.index("put routes/osm-relation-1/profile.json")
    assert cloudflare.events.index(f"put {MANIFEST_KEY}") > cloudflare.events.index("load rows")


def test_an_unchanged_run_writes_no_rows_and_uploads_nothing(cloudflare, tmp_path, sampler):
    publish(cloudflare, tmp_path, sampler, osm_for_test_way())
    rows_before = [dict(row) for row in cloudflare.database.execute("SELECT * FROM routes ORDER BY id")]

    batch = publish(cloudflare, tmp_path, sampler, osm_for_test_way(), imported_at="2027-01-04T12:00:00Z")

    assert batch.applied == []
    assert batch.statements[0].startswith("INSERT INTO import_runs")  # the only statement loaded
    assert len(batch.statements) == 1
    assert [dict(row) for row in cloudflare.database.execute("SELECT * FROM routes ORDER BY id")] == rows_before
    assert cloudflare.puts() == []


def test_a_removed_variant_is_deleted_with_its_objects(cloudflare, tmp_path, sampler):
    publish(cloudflare, tmp_path, sampler, osm_for_test_way())
    osm = osm_for_test_way()
    members, tags = osm.relations[1]
    osm.relations[1] = ([member for member in members if member[1] != 4], tags)

    publish(cloudflare, tmp_path, sampler, osm, imported_at="2027-01-04T12:00:00Z")

    assert "osm:relation:4" not in cloudflare.route_ids()
    assert "routes/osm-relation-4/geometry.geojson" not in cloudflare.bucket
    assert f"put {MANIFEST_KEY}" in cloudflare.events


def test_a_run_over_its_budget_stops_between_families_and_the_next_run_finishes(cloudflare, tmp_path, sampler):
    osm = osm_for_test_way()
    osm.path_along(30, 3000, [0.020, 0.030])  # a second route, so there are two families to load
    osm.relation(9, [("w", 30, "")], type="route", route="hiking", network="rwn", name="Other Way")
    members, tags = osm.relations[1]
    osm.relations[1] = (members, {**tags, "network": "nwn"})

    routes = [configured_route(), configured_route(relation_id=9, slug="other-way")]
    first = publish(cloudflare, tmp_path, sampler, osm, routes=routes, max_rows_written=40)

    assert first.status == "partial"
    assert cloudflare.route_ids() == {"osm:relation:1", "osm:relation:2", "osm:relation:3", "osm:relation:4"}
    assert not any(key.startswith("routes/osm-relation-9/") for key in cloudflare.bucket)  # held back with its row
    assert cloudflare.import_runs()[-1] == {"status": "partial", "pending_changes": 1}

    second = publish(cloudflare, tmp_path, sampler, osm, routes=routes, max_rows_written=40)

    assert second.status == "succeeded"
    assert "osm:relation:9" in cloudflare.route_ids()
    assert cloudflare.import_runs()[-1] == {"status": "succeeded", "pending_changes": 0}


def test_a_dry_run_reports_the_changes_and_writes_nothing(cloudflare, tmp_path, sampler):
    publish(cloudflare, tmp_path, sampler, osm_for_test_way())
    changes_before = cloudflare.database.total_changes

    batch = publish(
        cloudflare,
        tmp_path,
        sampler,
        rename_relation(osm_for_test_way(), 3, "Test Way (Eastern Section)"),
        dry_run=True,
    )

    assert [dict(unit.changes) for unit in batch.applied] == [{"update": 1}]
    assert cloudflare.database.total_changes == changes_before
    assert cloudflare.puts() == []


def test_the_load_reports_what_d1_says_it_wrote():
    wrangler_output = '[{"results": [], "success": true, "meta": {"rows_read": 1234, "rows_written": 8013}}]'

    assert publishing.describe_reported_usage(wrangler_output) == "D1 reported 1,234 rows read and 8,013 rows written"
    assert publishing.describe_reported_usage("Executed") == "D1 didn't report rows read and written"


def current_overview(cloudflare) -> dict:
    return json.loads(cloudflare.bucket[CURRENT_OVERVIEW_KEY])


def test_a_run_writes_the_overview_of_its_main_routes_after_the_rows_and_names_it_last(cloudflare, tmp_path, sampler):
    publish(cloudflare, tmp_path, sampler, osm_for_test_way())

    current = current_overview(cloudflare)
    assert cloudflare.events[-1] == f"put {CURRENT_OVERVIEW_KEY}"
    assert cloudflare.events.index(f"put {current['routes']}") > cloudflare.events.index("load rows")
    summaries = json.loads(cloudflare.bucket[current["routes"]])
    assert [summary["slug"] for summary in summaries] == ["test-way"]  # its stages and variant aren't browsed
    assert summaries[0]["countries"] == ["gb"]
    assert summaries[0]["walkingSeconds"] > 0
    lines = json.loads(cloudflare.bucket[current["lines"]])
    assert [feature["properties"]["slug"] for feature in lines["features"]] == ["test-way"]
    walking_times = json.loads(cloudflare.bucket[current["walkingTimes"]])
    assert {entry["id"] for entry in walking_times} == cloudflare.route_ids()  # stages and variants too


def test_an_unchanged_overview_is_not_written_again(cloudflare, tmp_path, sampler):
    publish(cloudflare, tmp_path, sampler, osm_for_test_way())

    publish(cloudflare, tmp_path, sampler, osm_for_test_way(), imported_at="2027-01-04T12:00:00Z")

    assert not any(key.startswith("overview/") for key in cloudflare.puts())


def test_a_changed_overview_replaces_the_current_one_and_keeps_the_one_before_it(cloudflare, tmp_path, sampler):
    publish(cloudflare, tmp_path, sampler, osm_for_test_way())
    first = current_overview(cloudflare)
    publish(cloudflare, tmp_path, sampler, rename_relation(osm_for_test_way(), 1, "Test Way Renamed"))
    second = current_overview(cloudflare)

    publish(cloudflare, tmp_path, sampler, rename_relation(osm_for_test_way(), 1, "Test Way Renamed Again"))

    third = current_overview(cloudflare)
    assert json.loads(cloudflare.bucket[third["routes"]])[0]["name"] == "Test Way Renamed Again"
    assert third["previous"] == {key: second[key] for key in ("routes", "lines", "walkingTimes")}
    assert first["routes"] not in cloudflare.bucket  # two overviews back: deleted
    assert third["lines"] == first["lines"] in cloudflare.bucket  # the lines didn't change, so they're kept
    assert f"put {third['lines']}" not in cloudflare.events  # and weren't uploaded again


def test_a_failure_to_read_the_current_overview_stops_the_run_rather_than_starting_afresh(
    cloudflare, tmp_path, sampler, monkeypatch
):
    publish(cloudflare, tmp_path, sampler, osm_for_test_way())
    healthy = cloudflare.wrangler

    def flaky(*arguments, capture=False):
        if arguments[2:4] == ("get", f"hiking-preview-assets/{CURRENT_OVERVIEW_KEY}"):
            raise RuntimeError("wrangler r2 object get failed: fetch failed")
        return healthy(*arguments, capture=capture)

    monkeypatch.setattr(publishing, "_wrangler", flaky)

    with pytest.raises(RuntimeError, match="fetch failed"):
        publish(cloudflare, tmp_path, sampler, rename_relation(osm_for_test_way(), 1, "Test Way Renamed"))


def test_a_changed_route_still_waiting_for_its_load_keeps_its_live_slug_in_the_overview(cloudflare, tmp_path, sampler):
    output, files = build_test_run(osm_for_test_way(), tmp_path, sampler)
    run = RunToPublish(output.rows, output.objects, files.objects_root, output.provenance, ("gb",))
    main_route = next(row for row in output.rows if row.kind == "route")
    live = LiveState(rows={main_route.id: {"slug": "test-way-before"}}, aliases={}, slug_aliases={})

    rows = publishing.live_rows_after_load(run, live, pending_ids={row.id for row in output.rows})

    assert [row.slug for row in rows] == ["test-way-before"]  # new stages and variant that wait are left out


def publish_abroad(cloudflare, tmp_path, sampler, slug="camino-test", imported_at="2026-12-29T12:00:00Z"):
    """Test Way again, as relations 101-104 in Spain: a run over another country's routes."""
    osm = osm_for_test_way()
    renumbered = {}
    for relation_id, (members, tags) in osm.relations.items():
        renumbered[relation_id + 100] = ([(t, ref + 100 if t == "r" else ref, role) for t, ref, role in members], tags)
    osm.relations = renumbered
    route = configured_route(relation_id=ROUTE_ID + 100, slug=slug)
    (tmp_path / "abroad").mkdir(exist_ok=True)
    output, files = build_test_run(osm, tmp_path / "abroad", sampler, routes=[route], imported_at=imported_at)
    rows = [replace(row, countries='["es"]') for row in output.rows]
    run = RunToPublish(rows, output.objects, files.objects_root, output.provenance, ("es",))
    cloudflare.events.clear()
    return publishing.publish(publishing.TARGETS["preview"], run, tmp_path / "work", max_rows_written=20_000)


def test_a_run_over_other_countries_leaves_the_uk_routes_alone_and_adds_to_the_overview(cloudflare, tmp_path, sampler):
    publish(cloudflare, tmp_path, sampler, osm_for_test_way())
    uk_ids = cloudflare.route_ids()

    batch = publish_abroad(cloudflare, tmp_path, sampler)

    assert all(unit.changes["delete"] == 0 for unit in batch.applied)
    assert cloudflare.route_ids() == uk_ids | {f"osm:relation:{rid}" for rid in (101, 102, 103, 104)}
    current = current_overview(cloudflare)
    summaries = json.loads(cloudflare.bucket[current["routes"]])
    assert [(summary["slug"], summary["countries"]) for summary in summaries] == [
        ("camino-test", ["es"]),
        ("test-way", ["gb"]),
    ]
    lines = json.loads(cloudflare.bucket[current["lines"]])
    assert [feature["properties"]["slug"] for feature in lines["features"]] == ["camino-test", "test-way"]


def test_the_next_uk_run_keeps_the_routes_abroad_and_their_overview_unchanged(cloudflare, tmp_path, sampler):
    publish(cloudflare, tmp_path, sampler, osm_for_test_way())
    publish_abroad(cloudflare, tmp_path, sampler)
    overview_before = current_overview(cloudflare)

    batch = publish(cloudflare, tmp_path, sampler, osm_for_test_way(), imported_at="2027-01-04T12:00:00Z")

    assert batch.applied == []
    assert "osm:relation:101" in cloudflare.route_ids()
    assert current_overview(cloudflare) == overview_before
    assert not any(key.startswith("overview/") for key in cloudflare.puts())


def test_a_run_abroad_cannot_take_a_uk_routes_slug(cloudflare, tmp_path, sampler):
    publish(cloudflare, tmp_path, sampler, osm_for_test_way())

    with pytest.raises(ValueError, match="belong to routes in other countries' runs: test-way"):
        publish_abroad(cloudflare, tmp_path, sampler, slug="test-way")
