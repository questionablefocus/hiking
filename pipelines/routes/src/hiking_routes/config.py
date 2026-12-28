"""The run config: which extract to read, which networks to import, and per-route overrides (pilot-routes.json)."""

import json
from dataclasses import dataclass, field
from pathlib import Path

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


@dataclass(frozen=True)
class Exclusion:
    relation_id: int
    reason: str
    name: str | None = None  # for the quality report


@dataclass(frozen=True)
class RunConfig:
    """The extract, the networks to import every route of, and overrides: configured routes and exclusions."""

    country: str
    source: str  # the extract, for provenance, e.g. "geofabrik:europe/united-kingdom"
    extract_url: str
    routes: list[ConfiguredRoute]
    discover_networks: list[str] = field(default_factory=list)
    exclusions: list[Exclusion] = field(default_factory=list)


def load_run_config(path: Path) -> RunConfig:
    config = json.loads(path.read_text())
    return RunConfig(
        country=config["extract"]["country"],
        source=config["extract"]["source"],
        extract_url=config["extract"]["url"],
        routes=[
            ConfiguredRoute(
                slug=route["slug"],
                name=route["name"],
                relation_id=route["relation_id"],
                variant_relation_ids=route["variant_relation_ids"],
                start=NamedPoint(**route["start"]),
                end=NamedPoint(**route["end"]),
            )
            for route in config["routes"]
        ],
        discover_networks=config.get("discover", {}).get("networks", []),
        exclusions=[Exclusion(item["relation_id"], item["reason"]) for item in config.get("exclude", [])],
    )
