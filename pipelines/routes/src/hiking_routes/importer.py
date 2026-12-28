"""The routes import job, end to end: config → OSM extract → stitched lines → profiles → rows and R2 objects."""

from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path

from .config import RunConfig
from .d1_import import Provenance, write_import_sql
from .dem import DemSampler, prepare_copernicus_mosaics
from .download import download_verified
from .elevation import build_profile
from .extract import extract_relations
from .geo import geodesic_distance_m
from .osm_model import OsmRouteData, extract_timestamp, load_route_data, utc_iso
from .r2_objects import R2Object, route_objects, write_objects
from .route_family import RouteFamily, StitchedRelation, stitch_route_family
from .route_rows import RouteRow, build_route_row, route_id
from .slugs import SlugRequest, assign_slugs

ENDS_WARNING_M = 1000


@dataclass
class RunOutput:
    provenance: Provenance
    rows: list[RouteRow]
    objects: list[R2Object]


@dataclass(frozen=True)
class RunFiles:
    objects_root: Path
    import_sql: Path


def build_run(config: RunConfig, cache_dir: Path) -> RunOutput:
    """Download (cached), extract, stitch and measure every configured route with its stages and variants."""
    started_at = utc_iso(datetime.now(UTC))
    extract = download_verified(config.extract_url, cache_dir / "osm" / config.extract_url.rsplit("/", 1)[-1])
    provenance = Provenance(config.source, extract_timestamp(extract), started_at)
    run_pbf = extract_relations(extract, config.relation_ids, cache_dir / "work" / "routes-import.osm.pbf")
    families = stitch_families(config, load_route_data(run_pbf))
    bboxes = [_bbox(member) for family in families for member in family.members]
    sampler = DemSampler(prepare_copernicus_mosaics(bboxes, cache_dir / "copernicus-glo30"))
    return measure_families(families, sampler, config.country, provenance)


def stitch_families(config: RunConfig, data: OsmRouteData) -> list[RouteFamily]:
    families = []
    for route in config.routes:
        family = stitch_route_family(route, data)
        _warn_if_ends_are_off(family)
        families.append(family)
    return families


def measure_families(
    families: list[RouteFamily], sampler: DemSampler, country: str, provenance: Provenance
) -> RunOutput:
    names = {member.relation.id: _name(member, family) for family in families for member in family.members}
    slugs = assign_slugs(_slug_requests(families, names))
    output = RunOutput(provenance, rows=[], objects=[])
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
    return RunFiles(objects_root, write_import_sql(output.rows, output.provenance, work_dir / "import.sql"))


def _slug_requests(families: list[RouteFamily], names: dict[int, str]) -> list[SlugRequest]:
    requests = []
    for family in families:
        route_slug = family.configured.slug
        for member in family.members:
            name = names[member.relation.id]
            if member.kind == "route":
                requests.append(SlugRequest(member.relation.id, name, parent_slug=None, configured_slug=route_slug))
            else:
                requests.append(SlugRequest(member.relation.id, name, parent_slug=route_slug))
    return requests


def _name(member: StitchedRelation, family: RouteFamily) -> str:
    name = member.relation.tags.get("name")
    if name:
        return name
    if member.kind == "route":
        return family.configured.name
    return f"{family.configured.name} ({member.kind} {member.relation.id})"


def _bbox(member: StitchedRelation) -> tuple[float, float, float, float]:
    coords = [coord for piece in member.line.pieces for coord in piece.coords]
    lons, lats = [lon for lon, _ in coords], [lat for _, lat in coords]
    return min(lons), min(lats), max(lons), max(lats)


def _warn_if_ends_are_off(family: RouteFamily) -> None:
    """The stitched line should start and end near the configured official ends (an orientation check)."""
    pieces = family.route.line.pieces
    configured = family.configured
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
