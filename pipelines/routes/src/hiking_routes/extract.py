"""Cut a country extract down to what a run needs, using osmium-tool."""

import subprocess
from collections.abc import Iterable
from pathlib import Path

OSMIUM_GETID_SOME_MISSING = 1


def extract_relations(source_pbf: Path, relation_ids: Iterable[int], target: Path) -> Path:
    """The relations with everything they reference: stage sub-relations, ways and nodes.

    Relations that cross the extract's edge (international routes) reference objects that aren't in it, which
    osmium reports with exit status 1. That's expected: those parts of the route are simply missing.
    """
    target.parent.mkdir(parents=True, exist_ok=True)
    id_file = target.with_suffix(".ids.txt")
    id_file.write_text("".join(f"r{relation_id}\n" for relation_id in sorted(set(relation_ids))))
    command = ["osmium", "getid", "--add-referenced", "--overwrite", "-o", str(target), str(source_pbf), "-i"]
    result = subprocess.run([*command, str(id_file)], check=False)
    if result.returncode == OSMIUM_GETID_SOME_MISSING:
        print("  some referenced objects are outside the extract (expected for routes that cross its edge)")
    elif result.returncode != 0:
        raise subprocess.CalledProcessError(result.returncode, command)
    return target


def extract_route_relations(source_pbf: Path, target: Path) -> Path:
    """Every hiking or foot route relation, without its members: enough to plan the run (a couple of seconds)."""
    target.parent.mkdir(parents=True, exist_ok=True)
    command = ["osmium", "tags-filter", "--omit-referenced", "--overwrite", "-o", str(target), str(source_pbf)]
    subprocess.run([*command, "r/route=hiking,foot"], check=True)
    return target
