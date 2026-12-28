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

Exclusions known before stitching are made here: the config's exclusion list, and relations with neither a
name nor a ref (they can't be shown or given a slug).
"""

from dataclasses import dataclass, field

from .config import ConfiguredRoute, Exclusion, RunConfig
from .osm_model import OsmRelation
from .stitching import is_main_role

ROUTE_TYPES = {"route", "superroute"}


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
    for rid in sorted(candidates - configured.keys() - excluded.keys()):
        if not (relations[rid].tags.get("name") or relations[rid].tags.get("ref")):
            excluded[rid] = Exclusion(rid, "no name or ref")
    parents = list(configured) + sorted(candidates - configured.keys())
    own_route_networks = set(config.discover_networks)
    parent_of = _claim_children(
        [rid for rid in parents if rid not in excluded], relations, configured, own_route_networks
    )

    routes = []
    for rid in parents:
        if rid in excluded or rid in parent_of:
            continue
        stage_ids, variant_ids = _family_children(rid, relations, parent_of)
        overrides = configured.get(rid)
        if overrides:
            variant_ids = list(dict.fromkeys([*variant_ids, *overrides.variant_relation_ids]))
        routes.append(RoutePlan(rid, stage_ids, variant_ids, overrides))
    return RunPlan(routes, sorted(excluded.values(), key=lambda exclusion: exclusion.relation_id))


def _name_of(relations: dict[int, OsmRelation], relation_id: int) -> str | None:
    relation = relations.get(relation_id)
    return relation.tags.get("name") if relation else None


def _is_candidate(relation: OsmRelation, networks: set[str]) -> bool:
    return relation.tags.get("type") in ROUTE_TYPES and relation.tags.get("network") in networks


def _claim_children(
    parents: list[int],
    relations: dict[int, OsmRelation],
    configured: dict[int, ConfiguredRoute],
    own_route_networks: set[str],
) -> dict[int, int]:
    """child relation ID → the parent it belongs to. Configured routes are never claimed; their configured
    variants are claimed by them before anything else. own_route_networks are the networks whose relations are
    routes in their own right, so a main child of a different one of these networks isn't a stage."""
    parent_of = {variant: rid for rid, route in configured.items() for variant in route.variant_relation_ids}
    for parent_id in parents:
        parent_network = relations[parent_id].tags.get("network")
        for member in relations[parent_id].members:
            if member.type != "r" or member.ref in configured or member.ref == parent_id:
                continue
            child = relations.get(member.ref)
            child_network = child.tags.get("network") if child else None
            is_own_route = child_network in own_route_networks and child_network != parent_network
            if is_main_role(member.role.strip().lower()) and is_own_route:
                continue
            parent_of.setdefault(member.ref, parent_id)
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
