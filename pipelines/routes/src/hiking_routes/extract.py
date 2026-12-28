"""Cut a country extract down to the route relations a run needs, using osmium-tool."""

import subprocess
from collections.abc import Iterable
from pathlib import Path


def extract_relations(source_pbf: Path, relation_ids: Iterable[int], target: Path) -> Path:
    """The relations with everything they reference: stage sub-relations, ways and nodes."""
    target.parent.mkdir(parents=True, exist_ok=True)
    command = [
        "osmium",
        "getid",
        "--add-referenced",
        "--overwrite",
        "-o",
        str(target),
        str(source_pbf),
        *[f"r{relation_id}" for relation_id in sorted(set(relation_ids))],
    ]
    subprocess.run(command, check=True)
    return target
