"""Cut extracts down to what a run needs, using osmium-tool."""

import subprocess
from collections.abc import Iterable
from dataclasses import dataclass
from pathlib import Path

import osmium

from .config import Extract
from .osm_model import OsmRelation, load_route_data

OSMIUM_GETID_SOME_MISSING = 1


@dataclass(frozen=True)
class DownloadedExtract:
    extract: Extract
    path: Path

    @property
    def stem(self) -> str:
        return self.extract.file_name.removesuffix(".osm.pbf")


def read_route_relations(
    extracts: list[DownloadedExtract], work_dir: Path, configured_relation_ids: Iterable[int] = ()
) -> dict[int, OsmRelation]:
    """Every hiking or foot route relation in any of the extracts (a relation crossing several is in each), and the
    configured routes' relations whatever their route tag: the GM Ringway's superroute is tagged route=walking."""
    relations: dict[int, OsmRelation] = {}
    for downloaded in extracts:
        target = work_dir / f"route-relations-{downloaded.stem}.osm.pbf"
        relations |= load_route_data(extract_route_relations(downloaded.path, target)).relations
    configured_with_other_tags = sorted(set(configured_relation_ids) - relations.keys())
    if configured_with_other_tags:
        for downloaded in extracts:
            target = work_dir / f"configured-relations-{downloaded.stem}.osm.pbf"
            configured = extract_relations(downloaded.path, configured_with_other_tags, target, referenced=False)
            relations |= load_route_data(configured).relations
    return relations


def cut_run_relations(
    extracts: list[DownloadedExtract], relation_ids: list[int], work_dir: Path
) -> tuple[Path, dict[int, set[str]]]:
    """The run's relations with everything they reference, from every extract, merged into one file; and the
    countries each of their ways is in. A route crossing from one extract into the next is whole in the merge."""
    parts = []
    countries_by_way: dict[int, set[str]] = {}
    for downloaded in extracts:
        part = extract_relations(downloaded.path, relation_ids, work_dir / f"routes-import-{downloaded.stem}.osm.pbf")
        for way_id in _way_ids_in(part):
            countries_by_way.setdefault(way_id, set()).add(downloaded.extract.country)
        parts.append(part)
    return _merge(parts, work_dir / "routes-import.osm.pbf"), countries_by_way


def extract_relations(source_pbf: Path, relation_ids: Iterable[int], target: Path, *, referenced: bool = True) -> Path:
    """The relations with everything they reference: stage sub-relations, ways and nodes (or, with referenced=False,
    just the relations and their member lists).

    Relations that cross the extract's edge (international routes) reference objects that aren't in it, which
    osmium reports with exit status 1. That's expected: those parts of the route are simply missing.
    """
    target.parent.mkdir(parents=True, exist_ok=True)
    id_file = target.with_suffix(".ids.txt")
    id_file.write_text("".join(f"r{relation_id}\n" for relation_id in sorted(set(relation_ids))))
    command = [
        "osmium",
        "getid",
        *(["--add-referenced"] if referenced else []),
        "--overwrite",
        "-o",
        str(target),
        str(source_pbf),
        "-i",
        str(id_file),
    ]
    result = subprocess.run(command, check=False)
    if result.returncode == OSMIUM_GETID_SOME_MISSING:
        print("  some referenced objects are outside the extract (expected for routes that cross its edge)")
    elif result.returncode != 0:
        raise subprocess.CalledProcessError(result.returncode, command)
    return target


def extract_route_relations(source_pbf: Path, target: Path) -> Path:
    """Every route or superroute relation, without its members: enough to plan the run (including untagged stage
    sub-relations whose nested variants discovery needs to walk)."""
    target.parent.mkdir(parents=True, exist_ok=True)
    command = ["osmium", "tags-filter", "--omit-referenced", "--overwrite", "-o", str(target), str(source_pbf)]
    subprocess.run([*command, "r/type=route,superroute"], check=True)
    return target


def _merge(sources: list[Path], target: Path) -> Path:
    """One file with every object from the sources. Objects in several of them (a route crossing from one extract
    into the next, and its ways along the shared edge) are kept once."""
    target.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(["osmium", "merge", "--overwrite", "-o", str(target), *map(str, sources)], check=True)
    return target


def _way_ids_in(osm_path: Path) -> set[int]:
    return {way.id for way in osmium.FileProcessor(str(osm_path), osmium.osm.WAY)}
