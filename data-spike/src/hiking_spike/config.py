import json
from dataclasses import dataclass

from .paths import PILOT_ROUTES_CONFIG, PUBLISHED_FIGURES


@dataclass(frozen=True)
class NamedPoint:
    name: str
    lon: float
    lat: float


@dataclass(frozen=True)
class PilotRoute:
    slug: str
    name: str
    relation_id: int
    variant_relation_ids: list[int]
    start: NamedPoint
    end: NamedPoint


def load_pilot_routes() -> list[PilotRoute]:
    config = json.loads(PILOT_ROUTES_CONFIG.read_text())
    return [
        PilotRoute(
            slug=route["slug"],
            name=route["name"],
            relation_id=route["relation_id"],
            variant_relation_ids=route["variant_relation_ids"],
            start=NamedPoint(**route["start"]),
            end=NamedPoint(**route["end"]),
        )
        for route in config["routes"]
    ]


def load_published_figures() -> dict[str, dict]:
    return {route["slug"]: route for route in json.loads(PUBLISHED_FIGURES.read_text())["routes"]}
