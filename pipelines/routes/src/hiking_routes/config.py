"""The run config: which extracts to read, which networks to import, and per-route overrides (pilot-routes.json)."""

import json
from dataclasses import dataclass, field
from pathlib import Path
from typing import Literal

from .osm_model import LonLat


@dataclass(frozen=True)
class NamedPoint:
    name: str
    lon: float
    lat: float

    @property
    def lonlat(self) -> LonLat:
        return (self.lon, self.lat)


@dataclass(frozen=True)
class ConfiguredRoute:
    slug: str
    name: str
    relation_id: int
    variant_relation_ids: list[int]
    start: NamedPoint
    end: NamedPoint
    display_name: str | None = None  # a common English name to show instead of OSM's, e.g. "Camino Francés"
    cut_at_ends: bool = False  # the relation runs on past the official ends: cut its line at start and end
    continues_along: str | None = None  # the slug of a configured route this one continues along to its end
    # Walk the route stage by stage in the order its relation lists them, rather than by joining the nearest pieces:
    # the GM Ringway's first and last stages run side by side out of Manchester, which sends that the wrong way round.
    stages_in_member_order: bool = False
    # Names to show for stages and variants, by relation ID, where OSM's are codes: the CDT's alternates are named
    # from map codes ("CDT jn-GR Gila River Route"). OSM's name is kept as the part's local name.
    part_names: dict[int, str] = field(default_factory=dict)
    # How much longer than Tobler's time the route takes a thru-hiker, for the app's thru-hike estimate: rocks and
    # roots on the Appalachian Trail slow walkers in a way a slope-only function can't see.
    thru_hike_time_factor: float = 1.0
    # The trail organisation's published length, for routes whose relation has no distance tag (the PCT and the AT).
    # It's shown beside our measured distance, and wins over a distance tag.
    official_distance_m: int | None = None

    def __post_init__(self):
        if self.stages_in_member_order and self.cut_at_ends:
            raise ValueError(f"route {self.slug}: stages_in_member_order doesn't cut stages at the ends (cut_at_ends)")


@dataclass(frozen=True)
class Exclusion:
    relation_id: int
    reason: str
    name: str | None = None  # for the quality report


@dataclass(frozen=True)
class GroupingOverride:
    """A manual correction to route grouping (route_grouping.py), for the route with this relation ID: put it under
    parent_relation_id whatever its name, keep it on its own (kind "route"), or make it a "stage" or "variant"."""

    relation_id: int
    reason: str
    parent_relation_id: int | None = None
    kind: Literal["route", "stage", "variant"] | None = None

    def __post_init__(self):
        if self.kind not in (None, "route", "stage", "variant"):
            raise ValueError(f"group_overrides: relation {self.relation_id} has an unknown kind {self.kind!r}")
        if self.kind == "route" and self.parent_relation_id is not None:
            raise ValueError(f"group_overrides: relation {self.relation_id} can't both have a parent and be a route")


@dataclass(frozen=True)
class Extract:
    """A Geofabrik extract and the country it lies in. A route's countries are those of the extracts its ways are in."""

    country: str  # ISO 3166-1 alpha-2, lower case
    source: str  # for provenance, e.g. "geofabrik:europe/spain/galicia"
    url: str

    @property
    def file_name(self) -> str:
        return self.url.rsplit("/", 1)[-1]


@dataclass(frozen=True)
class RunConfig:
    """The extracts, the networks to import every route of, and overrides: configured routes and exclusions."""

    extracts: list[Extract]
    routes: list[ConfiguredRoute]
    discover_networks: list[str] = field(default_factory=list)
    exclusions: list[Exclusion] = field(default_factory=list)
    group_overrides: list[GroupingOverride] = field(default_factory=list)

    @property
    def source(self) -> str:
        """The run's provenance: its extracts' sources."""
        return " + ".join(extract.source for extract in self.extracts)

    @property
    def countries(self) -> tuple[str, ...]:
        """The run owns the routes passing through these countries (d1_diff.LiveState.owned_by)."""
        return tuple(sorted({extract.country for extract in self.extracts}))


def load_run_config(path: Path) -> RunConfig:
    config = json.loads(path.read_text())
    return RunConfig(
        extracts=[Extract(**extract) for extract in config["extracts"]],
        routes=[
            ConfiguredRoute(
                slug=route["slug"],
                name=route["name"],
                relation_id=route["relation_id"],
                variant_relation_ids=route["variant_relation_ids"],
                start=NamedPoint(**route["start"]),
                end=NamedPoint(**route["end"]),
                display_name=route.get("display_name"),
                cut_at_ends=route.get("cut_at_ends", False),
                continues_along=route.get("continues_along"),
                stages_in_member_order=route.get("stages_in_member_order", False),
                part_names={int(relation_id): name for relation_id, name in route.get("part_names", {}).items()},
                thru_hike_time_factor=route.get("thru_hike_time_factor", 1.0),
                official_distance_m=route.get("official_distance_m"),
            )
            for route in config["routes"]
        ],
        discover_networks=config.get("discover", {}).get("networks", []),
        exclusions=[Exclusion(item["relation_id"], item["reason"]) for item in config.get("exclude", [])],
        group_overrides=[GroupingOverride(**item) for item in config.get("group_overrides", [])],
    )
