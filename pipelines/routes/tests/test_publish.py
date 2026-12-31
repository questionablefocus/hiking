"""Loading a run with Wrangler: only real changes are written, within a budget, objects before rows.

Wrangler is replaced by a fake that runs D1 commands against SQLite with the real migrations/core and keeps R2
objects in memory, so the whole publish step runs as it would against Cloudflare.
"""

import json
from dataclasses import replace
from pathlib import Path

import pytest

from hiking_routes import publish as publishing
from hiking_routes.config import GroupingOverride
from hiking_routes.discovery import plan_run
from hiking_routes.importer import group_routes_by_name, measure_families, stitch_families, write_run_files
from hiking_routes.osm_model import load_route_data
from hiking_routes.overview import CURRENT_OVERVIEW_KEY
from hiking_routes.publish import MANIFEST_KEY, PublishRefusedError, RunToPublish

from .core_database import migrated_core_database
from .dem_fixtures import write_dem
from .osm_fixtures import ROUTE_ID, OsmFixture, configured_route, run_config
from .run_fixtures import build_test_run, osm_for_test_way, rename_relation

WRANGLER_PROGRESS_PREAMBLE = (
    "\x1b[90m├\x1b[39m Checking if file needs uploading\n"
    "\x1b[90m│\x1b[39m\n"
    "\x1b[90m├\x1b[39m 🌀 Uploading import.sql\n"
    "\x1b[90m│\x1b[39m 🌀 Uploading complete.\n"
    "\x1b[90m│\x1b[39m\n"
)


class FakeCloudflare:
    def __init__(self):
        self.database = migrated_core_database()
        self.bucket: dict[str, bytes] = {}
        self.events: list[str] = []

    def wrangler(self, *arguments: str, capture: bool = False) -> str:
        if arguments[:2] == ("d1", "execute") and "--command" in arguments:
            sql = arguments[arguments.index("--command") + 1]
            rows = [dict(row) for row in self.database.execute(sql)]
            if "--json" not in arguments:
                return f"Returned {len(rows)} row(s)"
            payload = json.dumps([{"results": rows, "success": True}])
            return (WRANGLER_PROGRESS_PREAMBLE if "--remote" in arguments else "") + payload
        if arguments[:2] == ("d1", "execute") and "--file" in arguments:
            self.events.append("load rows")
            changes_before = self.database.total_changes
            self.database.executescript(Path(arguments[arguments.index("--file") + 1]).read_text())
            written = self.database.total_changes - changes_before
            if "--json" not in arguments:
                return "Executed"
            if "--remote" in arguments:
                payload = json.dumps(
                    [
                        {
                            "results": [{"Rows read": max(written, 1), "Rows written": written}],
                            "success": True,
                            "meta": {"rows_read": max(written, 1), "rows_written": written},
                        }
                    ]
                )
                return WRANGLER_PROGRESS_PREAMBLE + payload
            return json.dumps([{"results": [], "success": True, "meta": {"duration": 0}}])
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

    def slugs_by_id(self) -> dict[str, str]:
        return {row["id"]: row["slug"] for row in self.database.execute("SELECT id, slug FROM routes")}


@pytest.fixture
def cloudflare(monkeypatch):
    fake = FakeCloudflare()
    monkeypatch.setattr(publishing, "_wrangler", fake.wrangler)
    return fake


@pytest.fixture
def sampler(tmp_path):
    dem = write_dem(tmp_path / "dem.tif", lambda lons: 100 + 10_000 * lons)
    yield dem
    dem.close()


def publish(
    cloudflare,
    tmp_path,
    sampler,
    osm,
    imported_at="2026-12-28T12:00:00Z",
    routes=None,
    target_name="preview",
    **options,
):
    cloudflare.events.clear()
    output, files = build_test_run(osm, tmp_path, sampler, routes=routes, imported_at=imported_at)
    run = RunToPublish(output.rows, output.objects, files.objects_root, output.provenance, ("gb",))
    options.setdefault("max_rows_written", 20_000)
    return publishing.publish(publishing.TARGETS[target_name], run, tmp_path / "work", **options)


def current_overview(cloudflare) -> dict:
    return json.loads(cloudflare.bucket[CURRENT_OVERVIEW_KEY])


def overview_summaries(cloudflare) -> dict[str, dict]:
    current = current_overview(cloudflare)
    return {summary["slug"]: summary for summary in json.loads(cloudflare.bucket[current["routes"]])}


def overview_lines(cloudflare) -> dict[str, dict]:
    current = current_overview(cloudflare)
    return {
        feature["properties"]["slug"]: feature
        for feature in json.loads(cloudflare.bucket[current["lines"]])["features"]
    }


def test_a_first_run_uploads_every_object_before_loading_every_row(cloudflare, tmp_path, sampler, capsys):
    batch = publish(cloudflare, tmp_path, sampler, osm_for_test_way())

    assert batch.status == "succeeded"
    assert cloudflare.route_ids() == {"osm:relation:1", "osm:relation:2", "osm:relation:3", "osm:relation:4"}
    for rid in (1, 2, 3, 4):
        assert f"routes/osm-relation-{rid}/geometry.geojson" in cloudflare.bucket
        assert f"routes/osm-relation-{rid}/profile.json" in cloudflare.bucket
    assert MANIFEST_KEY in cloudflare.bucket
    assert CURRENT_OVERVIEW_KEY in cloudflare.bucket
    assert cloudflare.events.index("load rows") > cloudflare.events.index("put routes/osm-relation-1/profile.json")
    assert cloudflare.events.index(f"put {MANIFEST_KEY}") > cloudflare.events.index("load rows")
    assert "D1 reported" in capsys.readouterr().out


def test_local_load_handles_missing_d1_usage_metrics(cloudflare, tmp_path, sampler, capsys):
    publish(cloudflare, tmp_path, sampler, osm_for_test_way(), target_name="local")

    assert "D1 didn't report rows read and written" in capsys.readouterr().out


def test_an_unchanged_run_writes_no_rows_and_uploads_nothing(cloudflare, tmp_path, sampler, capsys):
    publish(cloudflare, tmp_path, sampler, osm_for_test_way())
    rows_before = [dict(row) for row in cloudflare.database.execute("SELECT * FROM routes ORDER BY id")]
    capsys.readouterr()

    batch = publish(cloudflare, tmp_path, sampler, osm_for_test_way(), imported_at="2027-01-04T12:00:00Z")

    assert batch.status == "succeeded"
    assert batch.applied == []
    assert "D1 reported 1 rows read and 1 rows written" in capsys.readouterr().out  # only the import_runs row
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
    assert "routes/osm-relation-4/profile.json" not in cloudflare.bucket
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


def test_a_run_writes_the_overview_of_its_main_routes_after_the_rows_and_names_it_last(cloudflare, tmp_path, sampler):
    publish(cloudflare, tmp_path, sampler, osm_for_test_way())

    current = current_overview(cloudflare)
    assert cloudflare.events[-1] == f"put {CURRENT_OVERVIEW_KEY}"
    assert cloudflare.events.index(f"put {current['routes']}") > cloudflare.events.index("load rows")
    summaries = overview_summaries(cloudflare)
    assert list(summaries) == ["test-way"]  # its stages and variant aren't browsed
    assert summaries["test-way"]["countries"] == ["gb"]
    assert summaries["test-way"]["walkingSeconds"] > 0
    assert list(overview_lines(cloudflare)) == ["test-way"]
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
    assert overview_summaries(cloudflare)["test-way"]["name"] == "Test Way Renamed Again"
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


def two_simple_routes(
    alpha_name="Alpha Way", beta_name="Beta Way", beta_lons=(0.002, 0.008)
) -> tuple[OsmFixture, list]:
    osm = OsmFixture()
    osm.path_along(10, 100, [0.000, 0.006])
    osm.relation(1, [("w", 10, "")], type="route", route="hiking", network="nwn", name=alpha_name)
    osm.path_along(20, 200, list(beta_lons))
    osm.relation(2, [("w", 20, "")], type="route", route="hiking", network="rwn", name=beta_name)
    return osm, [configured_route(relation_id=1, slug="alpha-way"), configured_route(relation_id=2, slug="beta-way")]


def test_a_changed_route_waiting_for_its_load_keeps_its_live_summary_line_and_walking_time(
    cloudflare, tmp_path, sampler
):
    osm_before, routes_before = two_simple_routes()
    publish(cloudflare, tmp_path, sampler, osm_before, routes=routes_before)
    beta_summary_before = overview_summaries(cloudflare)["beta-way"]
    beta_line_before = overview_lines(cloudflare)["beta-way"]

    osm_after, _ = two_simple_routes(
        alpha_name="Alpha Way Renamed", beta_name="Beta Way Extended", beta_lons=(0.002, 0.012)
    )
    routes_after = [
        configured_route(relation_id=1, slug="alpha-way"),
        configured_route(relation_id=2, slug="beta-way-extended"),
    ]
    # Budget fits Alpha Way's update (~9 rows written + 2 for import_runs), leaving Beta Way pending.
    first = publish(
        cloudflare,
        tmp_path,
        sampler,
        osm_after,
        routes=routes_after,
        imported_at="2027-01-04T12:00:00Z",
        max_rows_written=15,
    )

    assert first.status == "partial"
    assert cloudflare.slugs_by_id()["osm:relation:2"] == "beta-way"
    assert overview_summaries(cloudflare)["alpha-way"]["name"] == "Alpha Way Renamed"
    # Waiting route keeps its existing overview summary, simplified line and walking time intact.
    assert overview_summaries(cloudflare)["beta-way"] == beta_summary_before
    assert overview_lines(cloudflare)["beta-way"] == beta_line_before
    assert "beta-way-extended" not in overview_summaries(cloudflare)

    second = publish(
        cloudflare,
        tmp_path,
        sampler,
        osm_after,
        routes=routes_after,
        imported_at="2027-01-05T12:00:00Z",
        max_rows_written=25,
    )

    assert second.status == "succeeded"
    assert "beta-way-extended" in overview_summaries(cloudflare)
    assert overview_summaries(cloudflare)["beta-way-extended"]["name"] == "Beta Way Extended"


def test_a_slug_swap_across_families_is_applied_atomically_across_a_partial_budget(cloudflare, tmp_path, sampler):
    osm = OsmFixture()
    osm.path_along(10, 100, [0.000, 0.004])
    osm.relation(1, [("w", 10, "")], type="route", route="hiking", network="nwn", name="Third Way")
    osm.path_along(20, 200, [0.004, 0.008])
    osm.relation(2, [("w", 20, "")], type="route", route="hiking", network="rwn", name="First Way")
    osm.path_along(30, 300, [0.008, 0.012])
    osm.relation(3, [("w", 30, "")], type="route", route="hiking", network="rwn", name="Second Way")
    initial_routes = [
        configured_route(relation_id=1, slug="third-way"),
        configured_route(relation_id=2, slug="first-way"),
        configured_route(relation_id=3, slug="second-way"),
    ]
    publish(cloudflare, tmp_path, sampler, osm, routes=initial_routes)

    # Third Way (nwn, priority 0) renames; First Way & Second Way (rwn) swap slugs (connected by slug parking).
    # A budget of 20 fits Third Way (~7 rows) plus one half of a split swap (~11 rows), so without atomic merging
    # First Way would park Second Way's slug and leave Second Way parked in D1.
    osm_swapped = OsmFixture()
    osm_swapped.path_along(10, 100, [0.000, 0.004])
    osm_swapped.relation(1, [("w", 10, "")], type="route", route="hiking", network="nwn", name="Third Way Renamed")
    osm_swapped.path_along(20, 200, [0.004, 0.008])
    osm_swapped.relation(2, [("w", 20, "")], type="route", route="hiking", network="rwn", name="Second Way")
    osm_swapped.path_along(30, 300, [0.008, 0.012])
    osm_swapped.relation(3, [("w", 30, "")], type="route", route="hiking", network="rwn", name="First Way")
    swapped_routes = [
        configured_route(relation_id=1, slug="third-way"),
        configured_route(relation_id=2, slug="second-way"),
        configured_route(relation_id=3, slug="first-way"),
    ]
    first = publish(
        cloudflare,
        tmp_path,
        sampler,
        osm_swapped,
        routes=swapped_routes,
        imported_at="2027-01-04T12:00:00Z",
        max_rows_written=20,
    )

    assert first.status == "partial"
    live_slugs = cloudflare.slugs_by_id()
    assert not any(slug.startswith("osm:relation:") for slug in live_slugs.values())
    assert (live_slugs["osm:relation:2"], live_slugs["osm:relation:3"]) == ("first-way", "second-way")
    overview_slugs = [
        summary["slug"] for summary in json.loads(cloudflare.bucket[current_overview(cloudflare)["routes"]])
    ]
    assert len(overview_slugs) == len(set(overview_slugs)) == 3
    assert overview_summaries(cloudflare)["third-way"]["name"] == "Third Way Renamed"

    # Second run has enough budget for the merged swap unit -> both swap together cleanly.
    second = publish(
        cloudflare,
        tmp_path,
        sampler,
        osm_swapped,
        routes=swapped_routes,
        imported_at="2027-01-05T12:00:00Z",
        max_rows_written=35,
    )

    assert second.status == "succeeded"
    assert (cloudflare.slugs_by_id()["osm:relation:2"], cloudflare.slugs_by_id()["osm:relation:3"]) == (
        "second-way",
        "first-way",
    )


def test_merged_routes_have_their_r2_objects_pruned_and_deleted_on_publish(cloudflare, tmp_path, sampler):
    osm = OsmFixture()
    osm.path_along(10, 100, [0.000, 0.005])
    osm.path_along(11, 200, [0.005, 0.010])
    osm.relation(2, [("w", 10, "")], type="route", route="hiking", network="rwn", name="Test Ring (North)")
    osm.relation(1, [("r", 2, ""), ("w", 11, "")], type="route", route="hiking", network="rwn", name="Test Ring")
    osm.relation(3, [("w", 10, "")], type="route", route="hiking", network="rwn", name="Test Ring (North)")

    def publish_grouped(subdir: str, overrides: list[GroupingOverride], imported_at: str):
        cloudflare.events.clear()
        work = tmp_path / subdir
        work.mkdir(parents=True, exist_ok=True)
        data = load_route_data(osm.write(work / "routes.osm"))
        config = run_config(group_overrides=overrides)
        families, _ = stitch_families(plan_run(config, data.relations), data)
        countries_by_way = dict.fromkeys(data.ways, ("gb",))
        provenance = publishing.Provenance("test", None, imported_at)
        output = measure_families(families, sampler, countries_by_way, provenance)
        group_routes_by_name(output, families, config.group_overrides)
        files = write_run_files(output, work / "files")
        run = RunToPublish(output.rows, output.objects, files.objects_root, provenance, ("gb",), output.merged_into)
        return publishing.publish(publishing.TARGETS["preview"], run, work / "publish", max_rows_written=20_000)

    # First run keeps relation 3 as its own route so its R2 objects are uploaded.
    publish_grouped("before", [GroupingOverride(3, "ungrouped first", kind="route")], "2026-12-28T12:00:00Z")
    assert "routes/osm-relation-3/geometry.geojson" in cloudflare.bucket
    assert "routes/osm-relation-3/profile.json" in cloudflare.bucket

    # Second run groups and merges relation 3 into stage 2: its R2 objects must be pruned and deleted.
    publish_grouped("after", [], "2027-01-04T12:00:00Z")
    assert "osm:relation:3" not in cloudflare.route_ids()
    assert "routes/osm-relation-3/geometry.geojson" not in cloudflare.bucket
    assert "routes/osm-relation-3/profile.json" not in cloudflare.bucket
    manifest = json.loads(cloudflare.bucket[MANIFEST_KEY])
    assert not any(key.startswith("routes/osm-relation-3/") for key in manifest)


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
    summaries = overview_summaries(cloudflare)
    assert [(slug, summary["countries"]) for slug, summary in summaries.items()] == [
        ("camino-test", ["es"]),
        ("test-way", ["gb"]),
    ]
    assert list(overview_lines(cloudflare)) == ["camino-test", "test-way"]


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


def test_shrink_guard_refuses_dropping_a_small_countrys_routes_even_when_total_drop_is_small(
    cloudflare, tmp_path, sampler, capsys
):
    osm = OsmFixture()
    routes = []
    for index in range(1, 7):
        start_lon = 0.001 * index
        osm.path_along(10 + index, 100 * index, [start_lon, start_lon + 0.002])
        osm.relation(index, [("w", 10 + index, "")], type="route", route="hiking", network="nwn", name=f"Route {index}")
        routes.append(configured_route(relation_id=index, slug=f"route-{index}"))

    def publish_countries(keep_ids: set[int], subdir: str, **options):
        work = tmp_path / subdir
        work.mkdir(parents=True, exist_ok=True)
        chosen = [r for r in routes if r.relation_id in keep_ids]
        output, files = build_test_run(osm, work, sampler, routes=chosen)
        rows = [replace(row, countries='["pt"]' if row.id == "osm:relation:6" else '["es"]') for row in output.rows]
        run = RunToPublish(rows, output.objects, files.objects_root, output.provenance, ("es", "pt"))
        cloudflare.events.clear()
        return publishing.publish(
            publishing.TARGETS["preview"], run, work / "publish", max_rows_written=20_000, **options
        )

    # 5 Spanish routes and 1 Portuguese route live.
    publish_countries({1, 2, 3, 4, 5, 6}, "initial")
    assert len(cloudflare.route_ids()) == 6

    # Dropping the 1 Portuguese route is 100% of pt (only 17% overall) -> refused.
    with pytest.raises(PublishRefusedError, match=r"pt \(1 of 1\)"):
        publish_countries({1, 2, 3, 4, 5}, "drop-pt")
    assert "osm:relation:6" in cloudflare.route_ids()

    # Dry run reports the refusal warning without raising or modifying D1.
    publish_countries({1, 2, 3, 4, 5}, "dry-run", dry_run=True)
    assert "allow-shrink" in capsys.readouterr().out
    assert "osm:relation:6" in cloudflare.route_ids()

    # Passing allow_shrink=True proceeds with the deletion.
    publish_countries({1, 2, 3, 4, 5}, "allow-pt", allow_shrink=True)
    assert "osm:relation:6" not in cloudflare.route_ids()
