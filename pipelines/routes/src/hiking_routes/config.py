"""The run config: which extracts to read, which networks to import, and per-route overrides (pilot-routes.json)."""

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
            )
            for route in config["routes"]
        ],
        discover_networks=config.get("discover", {}).get("networks", []),
        exclusions=[Exclusion(item["relation_id"], item["reason"]) for item in config.get("exclude", [])],
    )
