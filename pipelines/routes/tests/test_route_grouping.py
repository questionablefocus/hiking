"""Sections, links and alternatives that OSM keeps as routes of their own are grouped under their main route."""

import math

import pytest

from hiking_routes.config import GroupingOverride
from hiking_routes.d1_diff import read_live_state
from hiking_routes.d1_import import Provenance, prepare_import, write_import_sql
from hiking_routes.discovery import plan_run
from hiking_routes.importer import group_routes_by_name, measure_families, stitch_families, write_run_files
from hiking_routes.osm_model import load_route_data
from hiking_routes.overview import build_overview

from .core_database import migrated_core_database
from .dem_fixtures import write_dem
from .osm_fixtures import LAT, OsmFixture, run_config

RING_CENTRE = (0.0075, LAT)
RING_NODES = 12  # one way per two nodes, so six ways of about 300 m


def ring_with_sections_and_a_link() -> OsmFixture:
    """Test Ring, a loop of about 1.9 km, and its sections as routes of their own (listed out of walking order, as
    the Capital Ring's are), a link off its east side, and a route of the same name 35 km away."""
    osm = OsmFixture()
    for index in range(RING_NODES):
        angle = 2 * math.pi * index / RING_NODES
        osm.node(100 + index, RING_CENTRE[0] + 0.006 * math.cos(angle), LAT + 0.0015 * math.sin(angle))
    for index in range(0, RING_NODES, 2):
        osm.way(10 + index // 2, [100 + index, 101 + index, 100 + (index + 2) % RING_NODES])
    ring_ways = [("w", 10 + index, "") for index in range(RING_NODES // 2)]
    osm.relation(1, ring_ways, type="route", route="hiking", network="rwn", name="Test Ring", roundtrip="yes")
    for relation_id, section, ways in ((33, "01", (10, 11)), (31, "02", (12, 13)), (32, "03", (14, 15))):
        members = [("w", way, "") for way in ways]
        osm.relation(
            relation_id, members, type="route", route="hiking", network="rwn", name=f"Test Ring (Section {section})"
        )
    osm.node(200, RING_CENTRE[0] + 0.010, LAT)
    osm.way(20, [100, 200])  # east from the ring's eastern point (node 100)
    osm.relation(40, [("w", 20, "")], type="route", route="hiking", network="rwn", name="Test Ring Link")
    osm.node(300, 0.5, LAT)
    osm.node(301, 0.51, LAT)
    osm.way(30, [300, 301])
    osm.relation(50, [("w", 30, "")], type="route", route="hiking", network="rwn", name="Test Ring (Elsewhere)")
    return osm


def grouped_run(osm: OsmFixture, tmp_path, overrides=()):
    """A discovered run of every route in the fixture, grouped as build_run groups it."""
    tmp_path.mkdir(parents=True, exist_ok=True)
    data = load_route_data(osm.write(tmp_path / "routes.osm"))
    config = run_config(group_overrides=list(overrides))
    families, _ = stitch_families(plan_run(config, data.relations), data)
    sampler = write_dem(tmp_path / "dem.tif", lambda lons: 100 + 0 * lons)
    countries_by_way = dict.fromkeys(data.ways, ("gb",))
    output = measure_families(families, sampler, countries_by_way, Provenance("test", None, "2026-12-30T12:00:00Z"))
    group_routes_by_name(output, families, config.group_overrides)
    return output


def by_name(output):
    return {row.name: row for row in output.rows}


def test_sections_lying_along_a_ring_become_its_stages_in_walking_order(tmp_path):
    rows = by_name(grouped_run(ring_with_sections_and_a_link(), tmp_path))

    sections = [rows[f"Test Ring (Section {number})"] for number in ("01", "02", "03")]
    assert [(row.kind, row.parent_id, row.position) for row in sections] == [
        ("stage", "osm:relation:1", 0),
        ("stage", "osm:relation:1", 1),
        ("stage", "osm:relation:1", 2),
    ]
    assert rows["Test Ring"].kind == "route"


def test_a_link_branching_off_becomes_an_alternative(tmp_path):
    link = by_name(grouped_run(ring_with_sections_and_a_link(), tmp_path))["Test Ring Link"]

    assert (link.kind, link.parent_id, link.position) == ("variant", "osm:relation:1", 0)


def test_a_route_of_the_same_name_elsewhere_stays_a_route_of_its_own(tmp_path):
    output = grouped_run(ring_with_sections_and_a_link(), tmp_path)

    elsewhere = by_name(output)["Test Ring (Elsewhere)"]
    assert (elsewhere.kind, elsewhere.parent_id, elsewhere.position) == ("route", None, None)
    left_alone = next(left for left in output.grouping.left_alone if left.row.id == elsewhere.id)
    assert left_alone.line_match.nearest_end_m == pytest.approx(34_500, rel=0.02)


def test_a_link_off_a_link_is_grouped_under_the_main_route_too(tmp_path):
    osm = ring_with_sections_and_a_link()
    osm.node(201, RING_CENTRE[0] + 0.016, LAT)
    osm.node(202, RING_CENTRE[0] + 0.020, LAT)
    osm.way(20, [100, 200, 201])  # Test Ring Link, now 700 m long
    osm.way(22, [201, 202])  # on east from its end, 700 m from the ring at its nearest
    osm.relation(
        42, [("w", 22, "")], type="route", route="hiking", network="rwn", name="Test Ring Link (to the station)"
    )

    output = grouped_run(osm, tmp_path)

    onward = by_name(output)["Test Ring Link (to the station)"]
    assert (onward.kind, onward.parent_id) == ("variant", "osm:relation:1")


def test_grouping_changes_only_kind_parent_and_position_so_links_keep_working(tmp_path):
    osm = ring_with_sections_and_a_link()
    ungrouped = grouped_run(osm, tmp_path / "ungrouped", overrides=[keep_on_its_own(rid) for rid in (31, 32, 33, 40)])
    grouped = grouped_run(osm, tmp_path / "grouped")

    before, after = by_name(ungrouped), by_name(grouped)
    for name in ("Test Ring (Section 01)", "Test Ring (Section 02)", "Test Ring Link"):
        unchanged = {"id", "slug", "name", "distance_m", "geometry_key", "profile_key"}
        assert {column: getattr(after[name], column) for column in unchanged} == {
            column: getattr(before[name], column) for column in unchanged
        }
    assert after["Test Ring (Section 02)"].slug == "test-ring-section-02"


def test_the_overview_lists_only_main_routes_once_sections_are_grouped(tmp_path):
    output = grouped_run(ring_with_sections_and_a_link(), tmp_path)

    overview = build_overview(output.rows, {obj.key: obj.body for obj in output.objects})

    assert overview.route_count == 2  # Test Ring, and the route of the same name elsewhere


def test_overrides_force_a_parent_keep_a_route_on_its_own_or_force_a_kind(tmp_path):
    osm = ring_with_sections_and_a_link()
    osm.node(400, RING_CENTRE[0] - 0.010, LAT)
    osm.way(21, [106, 400])  # west from the ring's western point
    osm.relation(41, [("w", 21, "")], type="route", route="hiking", network="rwn", name="Station Spur")
    overrides = [
        GroupingOverride(41, "the station spur is part of the ring's waymarking", parent_relation_id=1),
        keep_on_its_own(40),
        GroupingOverride(31, "section 02 is signed as an alternative", kind="variant"),
    ]

    rows = by_name(grouped_run(osm, tmp_path, overrides))

    assert (rows["Station Spur"].kind, rows["Station Spur"].parent_id) == ("variant", "osm:relation:1")
    assert (rows["Test Ring Link"].kind, rows["Test Ring Link"].parent_id) == ("route", None)
    assert rows["Test Ring (Section 02)"].kind == "variant"
    assert [rows[f"Test Ring (Section {number})"].position for number in ("01", "03")] == [0, 1]


def ring_with_an_osm_stage() -> OsmFixture:
    """Test Ring with an OSM stage for its northern half, Test Ring (North), and as routes of their own: a copy of
    that stage carrying a station link, a section inside it, a section outside it and a flood diversion."""
    osm = ring_with_sections_and_a_link()
    for relation_id in (31, 32, 33, 40, 50):
        del osm.relations[relation_id]
    rwn = {"type": "route", "route": "hiking", "network": "rwn"}
    osm.relation(60, [("w", 10, ""), ("w", 11, ""), ("w", 12, "")], type="route", name="Test Ring (North)")
    ring_tags = osm.relations[1][1]
    osm.relations[1] = ([("r", 60, ""), ("w", 13, ""), ("w", 14, ""), ("w", 15, "")], ring_tags)
    osm.node(500, RING_CENTRE[0], LAT + 0.004)
    osm.way(70, [103, 500])  # north from the ring, inside Test Ring (North)
    osm.relation(71, [("w", 70, "")], type="route", name="Test Ring link to the station")
    osm.relation(72, [("r", 60, ""), ("r", 71, "alternative")], **rwn, name="Test Ring (North)")
    osm.relation(80, [("w", 10, ""), ("w", 11, "")], **rwn, name="Test Ring (Section 01)")
    osm.relation(81, [("w", 14, ""), ("w", 15, "")], **rwn, name="Test Ring (Section 03)")
    osm.relation(82, [("w", 13, "")], **rwn, name="Test Ring (diversion for flooding)")
    return osm


def test_a_copy_of_an_osm_stage_is_merged_into_it_and_its_links_move_to_the_stage(tmp_path):
    output = grouped_run(ring_with_an_osm_stage(), tmp_path)

    rows = {row.id: row for row in output.rows}
    assert "osm:relation:72" not in rows
    assert (rows["osm:relation:60"].kind, rows["osm:relation:60"].parent_id) == ("stage", "osm:relation:1")
    link = rows["osm:relation:71"]
    assert (link.kind, link.parent_id, link.position) == ("variant", "osm:relation:60", 0)
    assert output.merged_into == {"osm:relation:72": "osm:relation:60"}


def test_a_merged_route_leaves_its_id_as_an_alias_and_gives_the_stage_its_cleaner_slug(tmp_path):
    database = migrated_core_database()
    osm = ring_with_an_osm_stage()
    load_into(database, grouped_run(osm, tmp_path / "before", [keep_on_its_own(72)]), tmp_path / "before")
    assert slugs_of(database, "osm:relation:72", "osm:relation:60") == ["test-ring-north", "test-ring-north-60"]

    load_into(database, grouped_run(osm, tmp_path / "after"), tmp_path / "after")

    assert database.execute("SELECT count(*) FROM routes WHERE id = 'osm:relation:72'").fetchone()[0] == 0
    aliases = database.execute("SELECT old_id, new_id FROM route_aliases").fetchall()
    assert [tuple(alias) for alias in aliases] == [("osm:relation:72", "osm:relation:60")]
    assert slugs_of(database, "osm:relation:60") == ["test-ring-north"]
    assert redirects(database) == {"test-ring-north-60": "osm:relation:60"}
    link = database.execute("SELECT parent_id FROM routes WHERE id = 'osm:relation:71'").fetchone()
    assert link["parent_id"] == "osm:relation:60"


def test_a_stage_merged_before_takes_the_clean_slug_from_the_alias_that_redirected_it(tmp_path):
    """Production's Capital Ring stages were merged before stages took the cleaner slug: the clean slug was left
    as an alias of the stage. The next run moves it onto the stage, and the stage's old slug redirects instead."""
    database = migrated_core_database()
    osm = ring_with_an_osm_stage()
    load_into(database, grouped_run(osm, tmp_path / "before", [keep_on_its_own(72)]), tmp_path / "before")
    database.executescript(
        "DELETE FROM routes WHERE id = 'osm:relation:72';"
        "INSERT INTO route_aliases (old_id, new_id, created_at) VALUES ('osm:relation:72', 'osm:relation:60', 'x');"
        "INSERT INTO route_slug_aliases (old_slug, route_id, created_at) "
        "VALUES ('test-ring-north', 'osm:relation:60', 'x');"
        "UPDATE routes SET parent_id = 'osm:relation:60' WHERE id = 'osm:relation:71';"
    )

    load_into(database, grouped_run(osm, tmp_path / "after"), tmp_path / "after")

    assert slugs_of(database, "osm:relation:60") == ["test-ring-north"]
    assert redirects(database) == {"test-ring-north-60": "osm:relation:60"}


def ring_whose_stage_goes_by_a_short_name() -> OsmFixture:
    """ring_with_an_osm_stage, with the stage and its copy named after the ring's short name, "TR (North)", as the
    London LOOP's sections are under the London Outer Orbital Path: the copy's name doesn't extend the ring's."""
    osm = ring_with_an_osm_stage()
    for relation_id in (60, 72):
        members, tags = osm.relations[relation_id]
        osm.relations[relation_id] = (members, {**tags, "name": "TR (North)"})
    return osm


def test_a_copy_of_a_stage_under_another_name_stays_on_its_own_until_the_config_gives_it_the_route(tmp_path):
    osm = ring_whose_stage_goes_by_a_short_name()
    parent_set = [GroupingOverride(72, "a section of the ring under its short name", parent_relation_id=1)]

    on_its_own = {row.id: row for row in grouped_run(osm, tmp_path / "before").rows}
    grouped = grouped_run(osm, tmp_path / "after", parent_set)

    assert (on_its_own["osm:relation:72"].kind, on_its_own["osm:relation:72"].parent_id) == ("route", None)
    assert grouped.merged_into == {"osm:relation:72": "osm:relation:60"}
    link = next(row for row in grouped.rows if row.id == "osm:relation:71")
    assert link.parent_id == "osm:relation:60"


def test_a_stage_named_after_its_copy_takes_the_copy_s_slug_without_the_route_s_in_front(tmp_path):
    """The London LOOP's stages were london-outer-orbital-path-london-loop-section-1 and so on, beside copies at
    london-loop-section-1: the merged stage takes the copy's slug, and its old one redirects."""
    database = migrated_core_database()
    osm = ring_whose_stage_goes_by_a_short_name()
    load_into(database, grouped_run(osm, tmp_path / "before"), tmp_path / "before")
    assert slugs_of(database, "osm:relation:72", "osm:relation:60") == ["tr-north", "test-ring-tr-north"]
    parent_set = [GroupingOverride(72, "a section of the ring under its short name", parent_relation_id=1)]

    load_into(database, grouped_run(osm, tmp_path / "after", parent_set), tmp_path / "after")

    assert slugs_of(database, "osm:relation:60") == ["tr-north"]
    assert redirects(database) == {"test-ring-tr-north": "osm:relation:60"}
    aliases = database.execute("SELECT old_id, new_id FROM route_aliases").fetchall()
    assert [tuple(alias) for alias in aliases] == [("osm:relation:72", "osm:relation:60")]


def slugs_of(database, *row_ids: str) -> list[str]:
    return [
        database.execute("SELECT slug FROM routes WHERE id = ?", (row_id,)).fetchone()["slug"] for row_id in row_ids
    ]


def redirects(database) -> dict[str, str]:
    return dict(tuple(row) for row in database.execute("SELECT old_slug, route_id FROM route_slug_aliases"))


def test_a_section_inside_an_osm_stage_becomes_a_stage_of_that_stage(tmp_path):
    section = by_name(grouped_run(ring_with_an_osm_stage(), tmp_path))["Test Ring (Section 01)"]

    assert (section.kind, section.parent_id, section.position) == ("stage", "osm:relation:60", 0)


def test_a_section_outside_the_osm_stages_becomes_a_stage_and_the_stages_are_renumbered_along_the_route(tmp_path):
    rows = by_name(grouped_run(ring_with_an_osm_stage(), tmp_path)).values()

    stages = sorted((row for row in rows if row.parent_id == "osm:relation:1" and row.kind == "stage"), key=position)
    assert [(row.name, row.position) for row in stages] == [("Test Ring (North)", 0), ("Test Ring (Section 03)", 1)]


def test_a_diversion_alongside_the_route_is_still_an_alternative(tmp_path):
    diversion = by_name(grouped_run(ring_with_an_osm_stage(), tmp_path))["Test Ring (diversion for flooding)"]

    assert (diversion.kind, diversion.parent_id) == ("variant", "osm:relation:1")


def test_the_quality_report_lists_every_merge_grouping_and_move_with_its_reason_and_distances(tmp_path):
    output = grouped_run(ring_with_an_osm_stage(), tmp_path)

    report = write_run_files(output, tmp_path / "run").quality_report.read_text()

    assert "## Merged into the stage they duplicate (1)" in report
    assert "duplicates the stage Test Ring (North) | 0 m | 100% |" in report
    grouped = report[report.index("## Grouped under a main route (3)") : report.index("## Moved to the stage")]
    assert "| stage 0 of [Test Ring (North)](https://www.openstreetmap.org/relation/60)" in grouped
    assert "outside the route's OSM stages (7% overlap) | 0 m | 100% |" in grouped  # 7%: its ends touch it
    assert "named as an alternative or link" in grouped
    assert "## Moved to the stage their route was merged into (1)" in report
    assert "[Test Ring link to the station](https://www.openstreetmap.org/relation/71)" in report


def test_the_report_lists_name_matches_left_on_their_own(tmp_path):
    output = grouped_run(ring_with_sections_and_a_link(), tmp_path)

    report = write_run_files(output, tmp_path / "run").quality_report.read_text()

    left_alone = report[report.index("## Name matches left on their own (1)") :]
    assert "Test Ring (Elsewhere)" in left_alone
    assert "the line doesn't touch the main route | 34." in left_alone


def load_into(database, output, tmp_path) -> None:
    """The run's changes loaded into the SQLite stand-in for D1, as publish loads them."""
    live = read_live_state(lambda sql: [dict(row) for row in database.execute(sql)])
    batch = prepare_import(live, output.rows, output.provenance, merged_into=output.merged_into)
    database.executescript(write_import_sql(batch, tmp_path / "import.sql").read_text())


def position(row):
    return row.position


def test_invalid_or_cyclic_group_overrides_raise_a_clear_error(tmp_path):
    osm = ring_with_an_osm_stage()

    # Self-parenting override.
    with pytest.raises(ValueError, match="own parent"):
        grouped_run(osm, tmp_path / "self", [GroupingOverride(80, "bad self parent", parent_relation_id=80)])

    # Parenting under a stage (kind != "route").
    with pytest.raises(ValueError, match="not a route"):
        grouped_run(osm, tmp_path / "stage", [GroupingOverride(80, "parent is a stage", parent_relation_id=60)])

    # Cyclic override between two routes.
    with pytest.raises(ValueError, match="grouped under another route"):
        grouped_run(
            osm,
            tmp_path / "cycle",
            [
                GroupingOverride(80, "points to 81", parent_relation_id=81),
                GroupingOverride(81, "points back to 80", parent_relation_id=80),
            ],
        )


def keep_on_its_own(relation_id: int) -> GroupingOverride:
    return GroupingOverride(relation_id, "a test of the ungrouped run", kind="route")
