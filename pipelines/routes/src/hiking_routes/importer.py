"""The routes import job, end to end: config → OSM extract → run plan → stitched lines → profiles → rows and
R2 objects."""

from dataclasses import dataclass, field
from datetime import UTC, datetime
from pathlib import Path

from .config import Exclusion, RunConfig
from .d1_import import Provenance, write_import_sql
from .dem import DemSampler, prepare_copernicus_mosaics
from .discovery import RunPlan, plan_run
from .download import download_verified
from .elevation import build_profile
from .extract import extract_relations, extract_route_relations
from .geo import geodesic_distance_m
from .osm_model import OsmRouteData, extract_timestamp, load_route_data, utc_iso
from .quality import QualityInputs, quality_report
from .r2_objects import R2Object, route_objects, write_objects
from .route_family import RouteFamily, StitchedRelation, UnjoinableRouteError, stitch_route_family
from .route_rows import RouteRow, build_route_row, route_id
from .slugs import CONFIGURED_TIER, DISCOVERED_TIER, SlugRequest, assign_slugs

ENDS_WARNING_M = 1000


@dataclass
class RunOutput:
    provenance: Provenance
    rows: list[RouteRow]
    objects: list[R2Object]
    excluded: list[Exclusion] = field(default_factory=list)
    unnamed_relation_ids: set[int] = field(default_factory=set)  # rows named from their ref or their route

    @property
    def quality(self) -> QualityInputs:
        return QualityInputs(self.rows, self.excluded, self.unnamed_relation_ids)


@dataclass(frozen=True)
class RunFiles:
    objects_root: Path
    import_sql: Path
    quality_report: Path


def build_run(config: RunConfig, cache_dir: Path, *, discover: bool = True) -> RunOutput:
    """Download (cached), plan, extract, stitch and measure every route with its stages and variants.
    discover=False imports only the configured routes (the pilot)."""
    started_at = utc_iso(datetime.now(UTC))
    work_dir = cache_dir / "work"
    extract = download_verified(config.extract_url, cache_dir / "osm" / config.extract_url.rsplit("/", 1)[-1])
    provenance = Provenance(config.source, extract_timestamp(extract), started_at)
    relations = load_route_data(extract_route_relations(extract, work_dir / "route-relations.osm.pbf")).relations
    plan = plan_run(config, relations, discover=discover)
    print(f"Planned {len(plan.routes)} routes; {len(plan.excluded)} relations excluded")
    run_pbf = extract_relations(extract, plan.relation_ids, work_dir / "routes-import.osm.pbf")
    families, failed = stitch_families(plan, load_route_data(run_pbf))
    bboxes = [_bbox(member) for family in families for member in family.members]
    sampler = DemSampler(prepare_copernicus_mosaics(bboxes, cache_dir / "copernicus-glo30"))
    output = measure_families(families, sampler, config.country, provenance)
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
        _warn_if_ends_are_off(family)
        families.append(family)
    return families, failed


def measure_families(
    families: list[RouteFamily], sampler: DemSampler, country: str, provenance: Provenance
) -> RunOutput:
    names = {member.relation.id: _name(member, family) for family in families for member in family.members}
    slugs = assign_slugs(_slug_requests(families, names))
    output = RunOutput(provenance, rows=[], objects=[])
    output.unnamed_relation_ids = {
        member.relation.id for family in families for member in family.members if not member.relation.tags.get("name")
    }
    for family in families:
        for member in family.members:
            profile = build_profile([piece.coords for piece in member.line.pieces], sampler)
            if profile.filled_samples:
                print(f"  WARNING: {profile.filled_samples} samples on {names[member.relation.id]} had no height")
            row = build_route_row(
                member,
                slug=slugs[member.relation.id],
                name=names[member.relation.id],
                parent_relation_id=None if member.kind == "route" else family.route.relation.id,
                profile=profile,
                country=country,
                imported_at=provenance.started_at,
            )
            output.rows.append(row)
            output.objects += route_objects(row, member.line, profile)
        _print_summary(family, output.rows)
    return output


def write_run_files(output: RunOutput, work_dir: Path) -> RunFiles:
    objects_root = work_dir / "r2"
    write_objects(output.objects, objects_root)
    import_sql = write_import_sql(output.rows, output.provenance, work_dir / "import.sql")
    report = work_dir / "quality-report.md"
    report.write_text(quality_report(output.quality))
    return RunFiles(objects_root, import_sql, report)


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


def _name(member: StitchedRelation, family: RouteFamily) -> str:
    """The OSM name; for a route without one, the config's name or the ref; for a stage or variant without one,
    its route's name and the relation ID."""
    tags = member.relation.tags
    if tags.get("name"):
        return tags["name"]
    route_name = (
        family.route.relation.tags.get("name")
        or (family.plan.configured.name if family.plan.configured else None)
        or family.route.relation.tags.get("ref")
        or f"Route {family.route.relation.id}"
    )
    if member.kind == "route":
        return route_name
    return f"{route_name} ({member.kind} {member.relation.id})"


def _bbox(member: StitchedRelation) -> tuple[float, float, float, float]:
    coords = [coord for piece in member.line.pieces for coord in piece.coords]
    lons, lats = [lon for lon, _ in coords], [lat for _, lat in coords]
    return min(lons), min(lats), max(lons), max(lats)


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
