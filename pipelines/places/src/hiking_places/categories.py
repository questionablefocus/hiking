"""Place categories (PLAN.md 1.5) and the OSM tags that put an object in each one.

The rules are the single source of truth: categorising a tag set and building the osmium pre-filter both read them.
"""

from collections.abc import Mapping
from dataclasses import dataclass


@dataclass(frozen=True)
class CategoryRule:
    category: str
    # Any one of these tag sets puts an object in the category. Every tag in the set must match.
    tag_sets: tuple[Mapping[str, str], ...]


CATEGORY_RULES = (
    CategoryRule("campsite", ({"tourism": "camp_site"},)),
    CategoryRule("bothy", ({"tourism": "wilderness_hut"}, {"amenity": "shelter", "shelter_type": "basic_hut"})),
    CategoryRule("hut", ({"tourism": "alpine_hut"},)),
    CategoryRule("hostel", ({"tourism": "hostel"},)),
    CategoryRule("guesthouse", ({"tourism": "guest_house"},)),
    CategoryRule("hotel", ({"tourism": "hotel"},)),
    CategoryRule("water", ({"amenity": "drinking_water"}, {"natural": "spring"})),
    CategoryRule("shop", ({"shop": "convenience"}, {"shop": "supermarket"})),
    CategoryRule("pub", ({"amenity": "pub"},)),
    CategoryRule("cafe", ({"amenity": "cafe"},)),
    CategoryRule(
        "station",
        ({"railway": "station"}, {"railway": "halt"}, {"public_transport": "station", "train": "yes"}),
    ),
)

CATEGORIES = tuple(rule.category for rule in CATEGORY_RULES)


def categorise(tags: Mapping[str, str]) -> str | None:
    for rule in CATEGORY_RULES:
        if any(all(tags.get(key) == value for key, value in tag_set.items()) for tag_set in rule.tag_sets):
            return rule.category
    return None


def osmium_filter_expressions() -> list[str]:
    """`osmium tags-filter` expressions that keep every object some rule could match (and a little more)."""
    first_tags = sorted({next(iter(tag_set.items())) for rule in CATEGORY_RULES for tag_set in rule.tag_sets})
    return [f"nwr/{key}={value}" for key, value in first_tags]
