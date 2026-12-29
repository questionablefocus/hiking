"""A place as stored in the places table (docs/schema.md), and how OSM tags map onto it."""

from collections.abc import Mapping
from dataclasses import dataclass, field

WEBSITE_TAGS = ("website", "contact:website", "url")

ATTRIBUTE_TAGS = (
    "fee",
    "charge",
    "capacity",
    "beds",
    "rooms",
    "stars",
    "tents",
    "caravans",
    "backpacker",
    "backcountry",
    "reservation",
    "opening_hours",
    "seasonal",
    "phone",
    "contact:phone",
    "email",
    "contact:email",
    "operator",
    "brand",
    "access",
    "drinking_water",
    "toilets",
    "shower",
    "wheelchair",
    "dog",
    "food",
    "station",
    "addr:street",
    "addr:city",
    "addr:postcode",
    "description",
)

COORDINATE_DECIMALS = 6


@dataclass
class Place:
    id: str
    source: str
    source_ref: str
    category: str
    name: str | None
    lat: float
    lon: float
    website: str | None
    country: str  # ISO 3166-1 alpha-2, lower case: the country whose import owns the place
    attributes: dict[str, str] = field(default_factory=dict)
    source_updated_at: str | None = None

    @property
    def is_area(self) -> bool:
        return not self.source_ref.startswith("node:")


def place_from_osm(
    osm_type: str,
    osm_id: int,
    category: str,
    tags: Mapping[str, str],
    lon: float,
    lat: float,
    updated_at: str | None,
    country: str,
) -> Place:
    source_ref = f"{osm_type}:{osm_id}"
    return Place(
        id=f"osm:{source_ref}",
        source="osm",
        source_ref=source_ref,
        category=category,
        name=tags.get("name"),
        lat=round(lat, COORDINATE_DECIMALS),
        lon=round(lon, COORDINATE_DECIMALS),
        website=next((tags[key] for key in WEBSITE_TAGS if tags.get(key)), None),
        attributes={key: tags[key] for key in ATTRIBUTE_TAGS if key in tags},
        source_updated_at=updated_at,
        country=country,
    )
