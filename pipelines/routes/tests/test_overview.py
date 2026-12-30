"""The overview the app browses from: summaries and simplified lines of the main routes, as the app expects."""

import json
from dataclasses import replace

from hiking_routes.overview import (
    ROUTE_BROWSING_CONFIG,
    OverviewEntries,
    OverviewKeys,
    OverviewPointer,
    build_overview,
    next_pointer,
    part_name,
    walking_seconds,
)

from .seed_data import SEED_ROWS, seed_object, seed_objects


def test_walking_time_is_worked_out_as_the_app_does_it():
    south_downs_way = next(row for row in SEED_ROWS if row.slug == "south-downs-way")

    seconds = walking_seconds(json.loads(seed_object(south_downs_way.profile_key)))

    assert round(seconds / 3600, 1) == 35.8  # as test/routes-api.test.ts expects of the app


def test_the_overview_lists_each_main_route_with_what_the_home_page_filters_by():
    summaries = json.loads(build_overview(SEED_ROWS, seed_objects()).routes.body)

    assert len(summaries) == 9
    south_downs_way = next(summary for summary in summaries if summary["slug"] == "south-downs-way")
    assert south_downs_way["name"] == "South Downs Way"
    assert south_downs_way["network"] == "nwn"
    assert south_downs_way["countries"] == ["gb"]
    assert south_downs_way["roundtrip"] is False
    assert len(south_downs_way["bbox"]) == 4
    assert round(south_downs_way["walkingSeconds"] / 3600, 1) == 35.8


def test_main_routes_shorter_than_8_km_are_not_browsed():
    config = json.loads((ROUTE_BROWSING_CONFIG).read_text())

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


def test_each_main_route_lists_the_names_of_its_parts_so_a_search_for_a_section_finds_it():
    overview = build_overview(SEED_ROWS, seed_objects())
    summaries = {summary["slug"]: summary for summary in json.loads(overview.routes.body)}

    west_highland_way = summaries["west-highland-way"]["partNames"]
    assert west_highland_way[:2] == ["Milngavie to Drymen", "Drymen to Rowardennan"]  # stages first, in order
    assert "High Route to Fort William" in west_highland_way  # then variants
    assert summaries["hadrians-wall-path"]["partNames"] == []


def test_a_part_is_named_without_its_main_routes_name_in_front():
    assert part_name("Capital Ring (Section 03)", "Capital Ring") == "Section 03"
    assert part_name("1066 Country Walk - Hastings Link", "1066 Country Walk") == "Hastings Link"
    assert part_name("Pembrokeshire Coast Path", "Wales Coast Path") == "Pembrokeshire Coast Path"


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

    assert (first.routes.key, first.lines.key) == (second.routes.key, second.lines.key)


def test_an_overview_that_is_current_already_writes_no_pointer_and_deletes_nothing():
    current = OverviewPointer(OverviewKeys("r1", "l1"), OverviewKeys("r0", "l0"))

    assert next_pointer(current, OverviewKeys("r1", "l1")) == (None, set())


def test_a_new_overview_keeps_the_one_it_replaces_and_deletes_only_files_neither_uses():
    first, _ = next_pointer(None, OverviewKeys("r0", "l0"))
    renamed, deleted_after_rename = next_pointer(first, OverviewKeys("r1", "l0"))  # only the summaries changed
    redrawn, deleted_after_redraw = next_pointer(renamed, OverviewKeys("r2", "l1"))  # then the lines changed

    assert deleted_after_rename == set()
    assert redrawn == OverviewPointer(OverviewKeys("r2", "l1"), previous=OverviewKeys("r1", "l0"))
    assert deleted_after_redraw == {"r0"}  # l0 is still the previous pair's lines


def test_a_change_to_the_lines_alone_still_keeps_the_pair_it_replaces():
    current = OverviewPointer(OverviewKeys("r1", "l1"), OverviewKeys("r0", "l0"))

    pointer, deleted = next_pointer(current, OverviewKeys("r1", "l2"))

    assert pointer == OverviewPointer(OverviewKeys("r1", "l2"), previous=OverviewKeys("r1", "l1"))
    assert deleted == {"r0", "l0"}


def test_the_pointer_reads_back_as_it_was_written():
    pointer = OverviewPointer(OverviewKeys("r1", "l1"), OverviewKeys("r0", "l0"))

    assert OverviewPointer.from_json(json.loads(pointer.to_object().body)) == pointer


def test_the_walking_times_cover_every_row_stages_and_variants_too_as_the_app_works_them_out():
    walking_times = json.loads(build_overview(SEED_ROWS, seed_objects()).walking_times.body)

    assert [entry["id"] for entry in walking_times] == sorted(row.id for row in SEED_ROWS)
    south_downs_way = next(row for row in SEED_ROWS if row.slug == "south-downs-way")
    seconds = next(entry["walkingSeconds"] for entry in walking_times if entry["id"] == south_downs_way.id)
    assert round(seconds / 3600, 1) == 35.8


def test_a_run_over_some_countries_keeps_the_other_countries_walking_times():
    entries = OverviewEntries(
        [],
        [],
        [
            {"id": "osm:relation:1", "countries": ["gb"], "walkingSeconds": 3600},
            {"id": "osm:relation:2", "countries": ["es", "fr"], "walkingSeconds": 7200},
        ],
    )

    assert [entry["id"] for entry in entries.outside(["gb"]).walking_times] == ["osm:relation:2"]


def test_a_pointer_from_before_walking_times_reads_and_is_replaced():
    old = OverviewPointer.from_json({"routes": "r1", "lines": "l1"})

    pointer, deleted = next_pointer(old, OverviewKeys("r1", "l1", "w1"))

    assert old.current == OverviewKeys("r1", "l1")
    assert pointer == OverviewPointer(OverviewKeys("r1", "l1", "w1"), previous=OverviewKeys("r1", "l1"))
    assert deleted == set()
    assert json.loads(pointer.to_object().body) == {
        "routes": "r1",
        "lines": "l1",
        "walkingTimes": "w1",
        "previous": {"routes": "r1", "lines": "l1"},
    }


def test_a_route_whose_change_waits_for_a_later_load_keeps_its_current_walking_time():
    south_downs_way = next(row for row in SEED_ROWS if row.slug == "south-downs-way")

    overview = build_overview(SEED_ROWS, seed_objects(), held_walking_times={south_downs_way.id: 1234})

    walking_times = {entry["id"]: entry["walkingSeconds"] for entry in json.loads(overview.walking_times.body)}
    summary = next(entry for entry in json.loads(overview.routes.body) if entry["slug"] == "south-downs-way")
    assert walking_times[south_downs_way.id] == summary["walkingSeconds"] == 1234
