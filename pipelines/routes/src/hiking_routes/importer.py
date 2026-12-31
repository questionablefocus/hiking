"""The routes import job, end to end: config → OSM extracts → run plan → stitched lines → profiles → rows and
R2 objects."""

from collections.abc import Iterable, Mapping
from dataclasses import dataclass, field
from datetime import UTC, datetime
from pathlib import Path

from .config import Exclusion, GroupingOverride, RunConfig
from .d1_import import Provenance
from .dem import DemSampler, copernicus_tiles_along, prepare_copernicus_mosaics
from .discovery import RunPlan, plan_run
from .download import download_verified
from .elevation import build_profile
from .extract import DownloadedExtract, cut_run_relations, read_route_relations
from .geo import geodesic_distance_m
from .line_ends import continued_along
from .osm_model import OsmRouteData, OsmWay, extract_timestamp, load_route_data, utc_iso
from .quality import QualityInputs, quality_report
from .r2_objects import R2Object, route_objects, write_objects
from .route_family import RouteFamily, StitchedRelation, UnjoinableRouteError, stitch_route_family
from .route_grouping import GroupingResult, group_named_routes
from .route_grouping_report import grouping_report
from .route_rows import RouteRow, build_route_row, route_id
from .slugs import CONFIGURED_TIER, DISCOVERED_TIER, SlugRequest, assign_slugs

ENDS_WARNING_M = 1000
EN_DASH = "\u2013"

CountriesByWay = Mapping[int, Iterable[str]]  # way ID → the countries of the extracts it's in


@dataclass
class RunOutput:
    provenance: Provenance
    rows: list[RouteRow]
    objects: list[R2Object]
    excluded: list[Exclusion] = field(default_factory=list)
    unnamed_relation_ids: set[int] = field(default_factory=set)  # rows named from their ref or their route
    grouping: GroupingResult | None = None

    @property
    def merged_into(self) -> dict[str, str]:
        return self.grouping.merged_into if self.grouping else {}

    @property
    def quality(self) -> QualityInputs:
        report = grouping_report(self.grouping) if self.grouping else ""
        return QualityInputs(self.rows, self.excluded, self.unnamed_relation_ids, report)


@dataclass(frozen=True)
class RunFiles:
    objects_root: Path
    quality_report: Path


def build_run(config: RunConfig, cache_dir: Path, *, discover: bool = True) -> RunOutput:
    """Download (cached), plan, extract, stitch and measure every route with its stages and variants.
    discover=False imports only the configured routes (the pilot)."""
    started_at = utc_iso(datetime.now(UTC))
    work_dir = cache_dir / "work"
    extracts = [
        DownloadedExtract(extract, download_verified(extract.url, cache_dir / "osm" / extract.file_name))
        for extract in config.extracts
    ]
    provenance = Provenance(config.source, _oldest_extract_timestamp(extracts), started_at)
    configured_ids = [route.relation_id for route in config.routes]
    plan = plan_run(config, read_route_relations(extracts, work_dir, configured_ids), discover=discover)
    print(f"Planned {len(plan.routes)} routes; {len(plan.excluded)} relations excluded")
    run_pbf, countries_by_way = cut_run_relations(extracts, plan.relation_ids, work_dir)
    families, failed = stitch_families(plan, load_route_data(run_pbf))
    lines = [piece.coords for family in families for member in family.members for piece in member.line.pieces]
    mosaics = prepare_copernicus_mosaics(copernicus_tiles_along(lines), cache_dir / "copernicus-glo30")
    with DemSampler(mosaics) as sampler:
        output = measure_families(families, sampler, countries_by_way, provenance)
    group_routes_by_name(output, families, config.group_overrides)
    output.excluded = sorted([*plan.excluded, *failed], key=lambda exclusion: exclusion.relation_id)
    return output


def stitch_families(plan: RunPlan, data: OsmRouteData) -> tuple[list[RouteFamily], list[Exclusion]]:
    """Families that stitch into a line, and the routes that don't (excluded): no ways in the extract, or holes
    longer than the walked line. A configured route that doesn't stitch stops the run: the pilot must always
    be there."""
    families, failed = [], []
    for route_plan in plan.routes:
        try:
            family = stitch_route_family(route_plan, data)
        except UnjoinableRouteError as error:
            if route_plan.configured:
                raise
            name = data.relations[route_plan.relation_id].tags.get("name")
            failed.append(Exclusion(route_plan.relation_id, f"failed to join: {error}", name))
            continue
        line = family.route.line
        if not route_plan.configured and line.total_gap_m > line.length_m:
            reason = f"mostly holes: {line.length_m / 1000:.1f} km walked, {line.total_gap_m / 1000:.1f} km missing"
            failed.append(Exclusion(route_plan.relation_id, reason, family.route.relation.tags.get("name")))
            continue
        families.append(family)
    _continue_along_configured_routes(families)
    for family in families:
        _warn_if_ends_are_off(family)
    return families, failed


def _continue_along_configured_routes(families: list[RouteFamily]) -> None:
    """Routes the config says continue along another (the Norte and the Primitivo, on along the Camino Francés to
    Santiago) get the rest of that route's line after their own."""
    by_slug = {family.plan.configured.slug: family for family in families if family.plan.configured}
    for family in families:
        target_slug = family.plan.configured.continues_along if family.plan.configured else None
        if target_slug is None:
            continue
        if target_slug not in by_slug:
            raise LookupError(f"{family.plan.configured.slug} continues along {target_slug}, which isn't in the run")
        family.route.line = continued_along(family.route.line, by_slug[target_slug].route.line)


def measure_families(
    families: list[RouteFamily], sampler: DemSampler, countries_by_way: CountriesByWay, provenance: Provenance
) -> RunOutput:
    names = {member.relation.id: display_name(member, family) for family in families for member in family.members}
    slugs = assign_slugs(_slug_requests(families, names))
    output = RunOutput(provenance, rows=[], objects=[])
    output.unnamed_relation_ids = {
        member.relation.id for family in families for member in family.members if not member.relation.tags.get("name")
    }
    for family in families:
        configured = family.plan.configured
        for member in family.members:
            profile = build_profile([piece.coords for piece in member.line.pieces], sampler)
            if profile.filled_samples:
                print(f"  WARNING: {profile.filled_samples} samples on {names[member.relation.id]} had no height")
            row = build_route_row(
                member,
                slug=slugs[member.relation.id],
                name=names[member.relation.id],
                local_name=local_name(member, names[member.relation.id], family),
                parent_relation_id=None if member.kind == "route" else family.route.relation.id,
                profile=profile,
                countries=countries_of(member.ways, countries_by_way),
                imported_at=provenance.started_at,
                official_distance_m=configured.official_distance_m if configured and member.kind == "route" else None,
            )
            output.rows.append(row)
            time_factor = configured.thru_hike_time_factor if configured else 1.0
            output.objects += route_objects(row, member.line, profile, time_factor)
        _print_summary(family, output.rows)
    return output


def group_routes_by_name(output: RunOutput, families: list[RouteFamily], overrides: list[GroupingOverride]) -> None:
    """Sections, links and alternatives that OSM keeps as routes of their own, moved under their main route."""
    lines = {route_id(member.relation.id): member.line for family in families for member in family.members}
    output.grouping = group_named_routes(output.rows, lines, overrides)
    output.rows = output.grouping.rows
    referenced_prefixes = tuple(f"{row.geometry_key.rsplit('/', 1)[0]}/" for row in output.rows)
    output.objects = [obj for obj in output.objects if obj.key.startswith(referenced_prefixes)]


def countries_of(ways: list[OsmWay], countries_by_way: CountriesByWay) -> list[str]:
    """The countries of the extracts a route's ways were found in. Geofabrik extracts overlap by a small buffer,
    so a route that runs right along a border can pick up its neighbour."""
    return sorted({country for way in ways for country in countries_by_way.get(way.id, ())})


def write_run_files(output: RunOutput, work_dir: Path) -> RunFiles:
    objects_root = work_dir / "r2"
    write_objects(output.objects, objects_root)
    report = work_dir / "quality-report.md"
    report.write_text(quality_report(output.quality))
    return RunFiles(objects_root, report)


def _oldest_extract_timestamp(extracts: list[DownloadedExtract]) -> str | None:
    """The run's data is as fresh as its oldest extract; unknown if any extract lacks a timestamp."""
    if not extracts:
        return None
    timestamps = [extract_timestamp(downloaded.path) for downloaded in extracts]
    return min(timestamps) if all(timestamps) else None


def _slug_requests(families: list[RouteFamily], names: dict[int, str]) -> list[SlugRequest]:
    requests = []
    for family in families:
        configured = family.plan.configured
        tier = CONFIGURED_TIER if configured else DISCOVERED_TIER
        route_relation_id = family.route.relation.id
        for member in family.members:
            name = names[member.relation.id]
            if member.kind == "route":
                slug = configured.slug if configured else None
                requests.append(SlugRequest(member.relation.id, name, tier, configured_slug=slug))
            else:
                requests.append(SlugRequest(member.relation.id, name, tier, parent_id=route_relation_id))
    return requests


def display_name(member: StitchedRelation, family: RouteFamily) -> str:
    """The name the app shows: for a route, the config's display_name (a common English name, e.g. "Camino
    Francés" for OSM's Galician "Camiño Francés"), else OSM's name:en, else its name; for a stage or variant, the
    config's name for it (part_names: the Appalachian Trail's state sections are all named "Appalachian Trail"), else
    its own OSM name (their name:en is often a clumsy translation, "Northern Route (Asturia)"). A route with no name
    takes the config's name or its ref; a stage or variant with none, its route's name and where it runs (its from and
    to tags), or else its relation ID."""
    tags = member.relation.tags
    configured = family.plan.configured
    if member.kind == "route" and configured and configured.display_name:
        return configured.display_name
    if member.kind != "route" and configured and member.relation.id in configured.part_names:
        return configured.part_names[member.relation.id]
    english_name = tags.get("name:en") if member.kind == "route" else None  # parts' name:en is often clumsy
    if own_name := english_name or tags.get("name"):
        return own_name
    route_name = (
        display_name(family.route, family)
        if member.kind != "route"
        else (configured.name if configured else None) or tags.get("ref") or f"Route {member.relation.id}"
    )
    if member.kind == "route":
        return route_name
    if tags.get("from") and tags.get("to"):
        return f"{route_name}: {tags['from']} {EN_DASH} {tags['to']}"
    return f"{route_name} ({member.kind} {member.relation.id})"


def _repeats_route_name(name: str, family: RouteFamily) -> bool:
    return name == family.route.relation.tags.get("name")


def local_name(member: StitchedRelation, shown_name: str, family: RouteFamily) -> str | None:
    """OSM's name, in the local language, when the app shows another one: a subtitle, and found by search. Not for
    a part whose OSM name only repeats its route's."""
    osm_name = member.relation.tags.get("name")
    if not osm_name or osm_name == shown_name or (member.kind != "route" and _repeats_route_name(osm_name, family)):
        return None
    return osm_name


def _warn_if_ends_are_off(family: RouteFamily) -> None:
    """A configured route's line should start and end near its official ends (an orientation check)."""
    configured = family.plan.configured
    if configured is None:
        return
    pieces = family.route.line.pieces
    for label, point, official in (
        ("starts", pieces[0].coords[0], configured.start),
        ("ends", pieces[-1].coords[-1], configured.end),
    ):
        off_m = geodesic_distance_m(point, official.lonlat)
        if off_m > ENDS_WARNING_M:
            print(f"  WARNING: {configured.name} {label} {off_m / 1000:.1f} km from {official.name}")


def _print_summary(family: RouteFamily, rows: list[RouteRow]) -> None:
    route_row = next(row for row in rows if row.id == route_id(family.route.relation.id))
    print(
        f"{route_row.name}: {route_row.distance_m / 1000:.1f} km in {route_row.piece_count} piece(s), "
        f"{route_row.ascent_m} m ascent, {len(family.stages)} stages, {len(family.variants)} variants"
    )
