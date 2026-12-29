"""Browse hiking route relations across several extracts: search by name, and print a relation's tree.

uv run --project pipelines/routes python -I data-spike/d5/relations.py search 'camino|caminho' <relations.osm.pbf>...
uv run --project pipelines/routes python -I data-spike/d5/relations.py tree <relation_id> <relations.osm.pbf>...

The .osm.pbf files are `osmium tags-filter --omit-referenced ... r/route=hiking,foot` outputs, as the routes
import makes them (relations only, no ways).
"""

import re
import sys
from pathlib import Path

from hiking_routes.osm_model import OsmRelation, load_route_data

INTERESTING_TAGS = ("type", "route", "network", "ref", "distance", "operator", "osmc:symbol", "from", "to")


def load_relations(paths: list[Path]) -> dict[int, OsmRelation]:
    relations: dict[int, OsmRelation] = {}
    for path in paths:
        relations |= load_route_data(path).relations
    return relations


def parents_of(relations: dict[int, OsmRelation]) -> dict[int, list[tuple[int, str]]]:
    parents: dict[int, list[tuple[int, str]]] = {}
    for relation in relations.values():
        for member in relation.members:
            if member.type == "r":
                parents.setdefault(member.ref, []).append((relation.id, member.role))
    return parents


def describe(relation: OsmRelation) -> str:
    tags = relation.tags
    names = [f"{key}={value}" for key, value in tags.items() if key == "name" or key.startswith("name:")]
    others = [f"{key}={tags[key]}" for key in INTERESTING_TAGS if key in tags]
    ways = sum(member.type == "w" for member in relation.members)
    subrelations = sum(member.type == "r" for member in relation.members)
    return f"r{relation.id} [{ways} ways, {subrelations} rels] " + "; ".join(others + names)


def search(pattern: str, relations: dict[int, OsmRelation]) -> None:
    parents = parents_of(relations)
    regex = re.compile(pattern, re.IGNORECASE)
    for relation in sorted(relations.values(), key=lambda relation: relation.tags.get("name", "")):
        if any(regex.search(value) for key, value in relation.tags.items() if key.startswith("name")):
            parent_ids = ", ".join(f"r{rid} ({role or 'main'})" for rid, role in parents.get(relation.id, []))
            print(describe(relation) + (f"  <- {parent_ids}" if parent_ids else ""))


def tree(relation_id: int, relations: dict[int, OsmRelation], depth: int = 0, role: str = "") -> None:
    relation = relations.get(relation_id)
    prefix = "  " * depth + (f"({role}) " if role else "")
    if relation is None:
        print(f"{prefix}r{relation_id} (not in these extracts)")
        return
    print(prefix + describe(relation))
    for member in relation.members:
        if member.type == "r":
            tree(member.ref, relations, depth + 1, member.role or "main")


def main() -> None:
    command, argument, *paths = sys.argv[1:]
    relations = load_relations([Path(path) for path in paths])
    if command == "search":
        search(argument, relations)
    else:
        tree(int(argument), relations)


if __name__ == "__main__":
    main()
