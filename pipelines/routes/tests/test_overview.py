"""The overview the app browses from: summaries and simplified lines of the main routes, as the app expects."""

import json
from dataclasses import replace

from hiking_routes import publish as publishing
from hiking_routes.overview import (
    CURRENT_OVERVIEW_KEY,
    ROUTE_BROWSING_CONFIG,
    OverviewEntries,
    build_overview,
)
from hiking_routes.publish import RunToPublish

from .dem_fixtures import write_dem
from .run_fixtures import build_test_run, osm_for_test_way, rename_relation
from .seed_data import SEED_ROWS, seed_object, seed_objects
from .test_publish import FakeCloudflare


def test_the_overview_lists_each_main_route_with_what_the_home_page_filters_by():
    overview = build_overview(SEED_ROWS, seed_objects())
    summaries = json.loads(overview.routes.body)

    assert len(summaries) == 9
    south_downs_way = next(summary for summary in summaries if summary["slug"] == "south-downs-way")
    assert south_downs_way["name"] == "South Downs Way"
    assert south_downs_way["network"] == "nwn"
    assert south_downs_way["countries"] == ["gb"]
    assert south_downs_way["roundtrip"] is False
    assert len(south_downs_way["bbox"]) == 4
    # Walking time matches app/lib/walking-time.ts (test/routes-api.test.ts).
    assert round(south_downs_way["walkingSeconds"] / 3600, 1) == 35.8


def test_main_routes_shorter_than_8_km_are_not_browsed():
    config = json.loads(ROUTE_BROWSING_CONFIG.read_text())

    assert config["shortestListedMainRouteKm"] == 8


def test_a_main_route_shorter_than_the_shortest_listed_length_is_left_out_but_keeps_its_walking_time(
    shortest_length_listed,
):
    short = next(row for row in SEED_ROWS if row.slug == "hadrians-wall-path")
    rows = [replace(row, distance_m=shortest_length_listed - 1) if row is short else row for row in SEED_ROWS]

    overview = build_overview(rows, seed_objects())

    assert "hadrians-wall-path" not in [summary["slug"] for summary in json.loads(overview.routes.body)]
    lines = json.loads(overview.lines.body)["features"]
    assert "hadrians-wall-path" not in [line["properties"]["slug"] for line in lines]
    assert short.id in [entry["id"] for entry in json.loads(overview.walking_times.body)]


def test_short_stages_still_name_their_route_in_search(shortest_length_listed):
    stage = next(row for row in SEED_ROWS if row.name == "West Highland Way (Milngavie to Drymen)")
    rows = [replace(row, distance_m=1000) if row is stage else row for row in SEED_ROWS]

    summaries = {summary["slug"]: summary for summary in json.loads(build_overview(rows, seed_objects()).routes.body)}

    assert "Milngavie to Drymen" in summaries["west-highland-way"]["partNames"]


def test_another_runs_short_routes_are_left_out_of_the_overview_too(shortest_length_listed):
    def summary(slug: str, distance_m: int) -> dict:
        return {"slug": slug, "countries": ["es"], "distanceM": distance_m}

    def line(slug: str) -> dict:
        return {"type": "Feature", "properties": {"slug": slug}, "geometry": None}

    kept = OverviewEntries(
        [summary("short-camino-link", 500), summary("camino-frances", 770_000)],
        [line("short-camino-link"), line("camino-frances")],
        [],
    )

    overview = build_overview(SEED_ROWS, seed_objects(), kept)

    slugs = [summary["slug"] for summary in json.loads(overview.routes.body)]
    line_slugs = [line["properties"]["slug"] for line in json.loads(overview.lines.body)["features"]]
    assert "camino-frances" in slugs and "camino-frances" in line_slugs
    assert "short-camino-link" not in slugs and "short-camino-link" not in line_slugs


def test_each_main_route_lists_its_parts_without_repeating_the_main_routes_name():
    overview = build_overview(SEED_ROWS, seed_objects())
    summaries = {summary["slug"]: summary for summary in json.loads(overview.routes.body)}

    west_highland_way = summaries["west-highland-way"]["partNames"]
    assert west_highland_way[:2] == ["Milngavie to Drymen", "Drymen to Rowardennan"]  # stages first, in order
    assert "High Route to Fort William" in west_highland_way  # then variants
    assert summaries["hadrians-wall-path"]["partNames"] == []

    # Part names prefixed by dash or distinct from the main route name are stripped or kept cleanly.
    whw_main = next(row for row in SEED_ROWS if row.slug == "west-highland-way")
    whw_stages = [row for row in SEED_ROWS if row.parent_id == whw_main.id and row.kind == "stage"]
    renamed = [
        replace(row, name="West Highland Way - First Leg")
        if row is whw_stages[0]
        else replace(row, name="Independent Section Name")
        if row is whw_stages[1]
        else row
        for row in SEED_ROWS
    ]
    renamed_summaries = {
        summary["slug"]: summary for summary in json.loads(build_overview(renamed, seed_objects()).routes.body)
    }
    assert renamed_summaries["west-highland-way"]["partNames"][:2] == ["First Leg", "Independent Section Name"]


def test_each_line_is_simplified_to_about_50_m_and_rounded_to_4_decimal_places():
    rows = {row.slug: row for row in SEED_ROWS}
    lines = json.loads(build_overview(SEED_ROWS, seed_objects()).lines.body)

    for feature in lines["features"]:
        detailed = json.loads(seed_object(rows[feature["properties"]["slug"]].geometry_key))
        detailed_points = sum(len(piece) for piece in detailed["geometry"]["coordinates"])
        points = [point for piece in feature["geometry"]["coordinates"] for point in piece]
        assert len(points) < detailed_points
        assert all(round(value, 4) == value for point in points for value in point)


def test_the_same_routes_make_the_same_overview_keys():
    first = build_overview(SEED_ROWS, seed_objects())
    second = build_overview(list(reversed(SEED_ROWS)), seed_objects())

    assert (first.routes.key, first.lines.key, first.walking_times.key) == (
        second.routes.key,
        second.lines.key,
        second.walking_times.key,
    )


def test_the_walking_times_cover_every_row_stages_and_variants_too_as_the_app_works_them_out():
    walking_times = json.loads(build_overview(SEED_ROWS, seed_objects()).walking_times.body)

    assert [entry["id"] for entry in walking_times] == sorted(row.id for row in SEED_ROWS)
    south_downs_way = next(row for row in SEED_ROWS if row.slug == "south-downs-way")
    seconds = next(entry["walkingSeconds"] for entry in walking_times if entry["id"] == south_downs_way.id)
    assert round(seconds / 3600, 1) == 35.8


def test_a_legacy_overview_pointer_without_walking_times_is_upgraded_on_publish(tmp_path, monkeypatch):
    cloudflare = FakeCloudflare()
    monkeypatch.setattr(publishing, "_wrangler", cloudflare.wrangler)

    with write_dem(tmp_path / "dem.tif", lambda lons: 100 + 10_000 * lons) as sampler:
        (tmp_path / "first").mkdir()
        output, files = build_test_run(osm_for_test_way(), tmp_path / "first", sampler)
        run = RunToPublish(output.rows, output.objects, files.objects_root, output.provenance, ("gb",))
        publishing.publish(publishing.TARGETS["preview"], run, tmp_path / "work1", max_rows_written=20_000)

        # Simulate a legacy overview/current.json written before walkingTimes existed.
        pointer = json.loads(cloudflare.bucket[CURRENT_OVERVIEW_KEY])
        legacy_pointer = {"routes": pointer["routes"], "lines": pointer["lines"]}
        cloudflare.bucket[CURRENT_OVERVIEW_KEY] = json.dumps(legacy_pointer).encode()
        cloudflare.events.clear()

        (tmp_path / "second").mkdir()
        output2, files2 = build_test_run(
            rename_relation(osm_for_test_way(), 1, "Test Way Updated"),
            tmp_path / "second",
            sampler,
            imported_at="2027-01-04T12:00:00Z",
        )
        run2 = RunToPublish(output2.rows, output2.objects, files2.objects_root, output2.provenance, ("gb",))
        publishing.publish(publishing.TARGETS["preview"], run2, tmp_path / "work2", max_rows_written=20_000)

    upgraded = json.loads(cloudflare.bucket[CURRENT_OVERVIEW_KEY])
    assert "walkingTimes" in upgraded
    assert upgraded["previous"] == legacy_pointer
    assert upgraded["walkingTimes"] in cloudflare.bucket


def test_a_route_whose_change_waits_for_a_later_load_keeps_its_current_walking_time():
    south_downs_way = next(row for row in SEED_ROWS if row.slug == "south-downs-way")

    overview = build_overview(SEED_ROWS, seed_objects(), held_walking_times={south_downs_way.id: 1234})

    walking_times = {entry["id"]: entry["walkingSeconds"] for entry in json.loads(overview.walking_times.body)}
    summary = next(entry for entry in json.loads(overview.routes.body) if entry["slug"] == "south-downs-way")
    assert walking_times[south_downs_way.id] == summary["walkingSeconds"] == 1234
