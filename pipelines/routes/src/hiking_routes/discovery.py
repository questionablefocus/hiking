"""Which relations become core.routes rows, and how: the run plan.

Every hiking or foot route relation in the extract with one of the configured networks (iwn, nwn, rwn) is a
candidate, plus the configured routes. Relations are then arranged into families:

- A relation listed by another with a main role (a stage) belongs to that parent, unless its network is a
  different candidate network: the West Highland Way is a main member of the iwn International Appalachian
  Trail, but stays a national route in its own right. Children with other networks (lwn sections, untagged
  parts) do belong to their parent.
- A relation listed with any other role (e.g. "alternative") is a variant of the parent.
- When several parents list the same relation, the first claims it: configured routes first, in config order,
  then the rest by ascending relation ID. So every relation is at most one row.
- Every candidate nobody claims is a route. Its direct stage children are stage rows, nested parts stay inside
  them, and variants found anywhere below it (plus the config's variant_relation_ids) are variant rows.

Exclusions known before stitching are made here: the config's exclusion list, and routes with neither a name
nor a ref (they can't be shown or given a slug; a nameless stage is fine, it's named after its route).
"""

from dataclasses import dataclass, field

from .config import ConfiguredRoute, Exclusion, RunConfig
from .osm_model import OsmRelation
from .stitching import is_main_role

ROUTE_TYPES = {"route", "superroute"}
HIKING_ROUTES = {"hiking", "foot"}


@dataclass(frozen=True)
class RoutePlan:
    """One route family to stitch: the route relation, which children become stage and variant rows, and any
    overrides from the config."""

    relation_id: int
    stage_ids: list[int]
    variant_ids: list[int]
    configured: ConfiguredRoute | None = None


@dataclass
class RunPlan:
    routes: list[RoutePlan]
    excluded: list[Exclusion] = field(default_factory=list)

    @property
    def relation_ids(self) -> list[int]:
        """Every relation to cut from the extract. Stage sub-relations come with their parents."""
        return [rid for plan in self.routes for rid in (plan.relation_id, *plan.variant_ids)]


def plan_run(config: RunConfig, relations: dict[int, OsmRelation], *, discover: bool = True) -> RunPlan:
    """relations: every hiking/foot route relation in the extract (tags and members; ways aren't needed)."""
    missing = [route.relation_id for route in config.routes if route.relation_id not in relations]
    if missing:
        raise LookupError(f"Configured routes not in the extract: {missing}")
    configured = {route.relation_id: route for route in config.routes}
    excluded = {
        exclusion.relation_id: Exclusion(
            exclusion.relation_id, exclusion.reason, _name_of(relations, exclusion.relation_id)
        )
        for exclusion in config.exclusions
    }
    networks = set(config.discover_networks) if discover else set()
    candidates = {rid for rid, relation in relations.items() if _is_candidate(relation, networks)}
    unidentifiable = {rid for rid in candidates - configured.keys() if not _has_name_or_ref(relations[rid])}
    parents = list(configured) + sorted(candidates - configured.keys())
    own_route_networks = set(config.discover_networks)
    parent_of = _claim_children(
        [rid for rid in parents if rid not in excluded and rid not in unidentifiable],
        relations,
        configured,
        own_route_networks,
    )
    # A nameless relation can still be someone's stage (it's then named after its route); only one left on
    # its own is excluded.
    for rid in sorted(unidentifiable - parent_of.keys() - excluded.keys()):
        excluded[rid] = Exclusion(rid, "no name or ref")

    routes = []
    for rid in parents:
        if rid in excluded or rid in parent_of:
            continue
        stage_ids, variant_ids = _family_children(rid, relations, parent_of)
        overrides = configured.get(rid)
        if overrides:
            variant_ids = list(dict.fromkeys([*variant_ids, *overrides.variant_relation_ids]))
        # An excluded stage or variant is left out of its family too, e.g. a relation bundling every alternative.
        stage_ids = [child for child in stage_ids if child not in excluded]
        variant_ids = [child for child in variant_ids if child not in excluded]
        routes.append(RoutePlan(rid, stage_ids, variant_ids, overrides))
    return RunPlan(routes, sorted(excluded.values(), key=lambda exclusion: exclusion.relation_id))


def _name_of(relations: dict[int, OsmRelation], relation_id: int) -> str | None:
    relation = relations.get(relation_id)
    return relation.tags.get("name") if relation else None


def _has_name_or_ref(relation: OsmRelation) -> bool:
    return bool(relation.tags.get("name") or relation.tags.get("ref"))


def _is_candidate(relation: OsmRelation, networks: set[str]) -> bool:
    return (
        relation.tags.get("type") in ROUTE_TYPES
        and relation.tags.get("route") in HIKING_ROUTES
        and relation.tags.get("network") in networks
    )


def _claim_children(
    parents: list[int],
    relations: dict[int, OsmRelation],
    configured: dict[int, ConfiguredRoute],
    own_route_networks: set[str],
) -> dict[int, int]:
    """child relation ID → the relation it belongs to (its route, or the stage or part it sits in).

    Each parent's tree is walked in turn, claiming every unclaimed child, so variants nested in untagged or lwn
    sections are found too. Configured routes are never claimed; their configured variants are claimed by them
    before anything else. own_route_networks are the networks whose relations are routes in their own right, so
    a main child of a different one of these networks isn't a stage."""
    parent_of = {variant: rid for rid, route in configured.items() for variant in route.variant_relation_ids}
    for top in parents:
        if top in parent_of:
            continue  # someone else's stage or variant: its tree was walked with theirs
        seen = {top}
        queue = [top]
        while queue:
            node = queue.pop(0)
            node_network = relations[node].tags.get("network") if node in relations else None
            for member in relations[node].members if node in relations else []:
                child = member.ref
                if member.type != "r" or child in seen or child in configured or child in parent_of:
                    continue
                child_relation = relations.get(child)
                child_network = child_relation.tags.get("network") if child_relation else None
                is_main = is_main_role(member.role.strip().lower())
                if is_main and child_network in own_route_networks and child_network != node_network:
                    continue
                seen.add(child)
                parent_of[child] = node
                if is_main:
                    queue.append(child)
    return parent_of


def _family_children(route_id: int, relations: dict[int, OsmRelation], parent_of: dict[int, int]):
    """Direct stage children of the route, and variants claimed anywhere in its tree of stages and parts."""
    stage_ids: list[int] = []
    variant_ids: list[int] = []
    visited = {route_id}
    queue = [route_id]
    while queue:
        node = queue.pop(0)
        for member in relations[node].members if node in relations else []:
            child = member.ref
            if member.type != "r" or child in visited or parent_of.get(child) != node:
                continue
            visited.add(child)
            if not is_main_role(member.role.strip().lower()):
                variant_ids.append(child)
                continue
            if node == route_id:
                stage_ids.append(child)
            queue.append(child)
    return stage_ids, variant_ids
