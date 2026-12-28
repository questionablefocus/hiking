"""The run config: which country extract to read, and which routes to import from it (see pilot-routes.json)."""

import json
from dataclasses import dataclass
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
class RunConfig:
    country: str
    source: str  # the extract, for provenance, e.g. "geofabrik:europe/united-kingdom"
    extract_url: str
    routes: list[ConfiguredRoute]

    @property
    def relation_ids(self) -> list[int]:
        """Every relation the run reads directly. Stage sub-relations come with their parents."""
        return [rid for route in self.routes for rid in (route.relation_id, *route.variant_relation_ids)]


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
    )
