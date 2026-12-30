"""Place categories (PLAN.md 1.5) and the OSM tags that put an object in each one.

The rules are the single source of truth: categorising a tag set and building the osmium pre-filter both read them.
"""

from collections.abc import Mapping
from dataclasses import dataclass, field


@dataclass(frozen=True)
class CategoryRule:
    category: str
    # Any one of these tag sets puts an object in the category. Every tag in the set must match.
    tag_sets: tuple[Mapping[str, str], ...]
    # ...unless one of these tags has one of these values.
    unless: Mapping[str, frozenset[str]] = field(default_factory=dict)

    def matches(self, tags: Mapping[str, str]) -> bool:
        if any(tags.get(key) in values for key, values in self.unless.items()):
            return False
        return any(all(tags.get(key) == value for key, value in tag_set.items()) for tag_set in self.tag_sets)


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
    # Shelters you can sleep in, like the Appalachian Trail's lean-tos (half of them say only shelter_type=lean_to,
    # the rest nothing). A basic_hut is a bothy, above; picnic, bus and other day shelters aren't for sleeping.
    CategoryRule(
        "shelter",
        ({"amenity": "shelter"},),
        unless={
            "shelter_type": frozenset(
                {"picnic_shelter", "gazebo", "pavilion", "public_transport", "sun_shelter", "field_shelter"}
            )
        },
    ),
    # For resupply by post: thru-hikers mail themselves food boxes.
    CategoryRule("post_office", ({"amenity": "post_office"},)),
    CategoryRule(
        "station",
        ({"railway": "station"}, {"railway": "halt"}, {"public_transport": "station", "train": "yes"}),
    ),
)

CATEGORIES = tuple(rule.category for rule in CATEGORY_RULES)


def categorise(tags: Mapping[str, str]) -> str | None:
    return next((rule.category for rule in CATEGORY_RULES if rule.matches(tags)), None)


def osmium_filter_expressions() -> list[str]:
    """`osmium tags-filter` expressions that keep every object some rule could match (and a little more)."""
    first_tags = sorted({next(iter(tag_set.items())) for rule in CATEGORY_RULES for tag_set in rule.tag_sets})
    return [f"nwr/{key}={value}" for key, value in first_tags]
