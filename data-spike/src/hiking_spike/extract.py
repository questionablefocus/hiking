"""Cut the UK extract down to the objects the spike needs, using osmium-tool."""

import subprocess
from pathlib import Path

from .config import load_pilot_routes
from .paths import PILOT_ROUTES_PBF, UK_PBF, UK_PLACES_PBF, UK_ROUTE_RELATIONS_PBF
from .places_categories import OSMIUM_FILTER_EXPRESSIONS

HIKING_ROUTE_FILTER = "r/route=hiking,foot"


def extract_all() -> None:
    extract_pilot_routes()
    extract_uk_route_relations()
    extract_uk_places()


def extract_pilot_routes() -> None:
    relation_ids = []
    for route in load_pilot_routes():
        relation_ids.append(route.relation_id)
        relation_ids.extend(route.variant_relation_ids)
    _run_osmium(["getid", "--add-referenced", str(UK_PBF), *[f"r{rid}" for rid in relation_ids]], PILOT_ROUTES_PBF)


def extract_uk_route_relations() -> None:
    """Every hiking/foot route relation in the UK with its member ways, for volume estimates."""
    _run_osmium(["tags-filter", str(UK_PBF), HIKING_ROUTE_FILTER], UK_ROUTE_RELATIONS_PBF)


def extract_uk_places() -> None:
    _run_osmium(["tags-filter", str(UK_PBF), *OSMIUM_FILTER_EXPRESSIONS], UK_PLACES_PBF)


def _run_osmium(arguments: list[str], output: Path) -> None:
    command = ["osmium", *arguments, "--overwrite", "-o", str(output)]
    print("$", " ".join(command))
    subprocess.run(command, check=True)
