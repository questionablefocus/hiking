"""Place categories from PLAN.md section 1.5, mapped from OSM tags."""

from collections.abc import Mapping

PLACES_TO_STAY = ("campsite", "bothy", "hut", "hostel", "guesthouse", "hotel")
OTHER_POINTS_OF_INTEREST = ("water", "shop", "pub", "cafe", "station", "bus_stop")
ALL_CATEGORIES = PLACES_TO_STAY + OTHER_POINTS_OF_INTEREST

# osmium tags-filter expressions that select every candidate object (nodes, ways and relations).
OSMIUM_FILTER_EXPRESSIONS = [
    "nwr/tourism=camp_site,camp_pitch,wilderness_hut,alpine_hut,hostel,guest_house,hotel",
    "nwr/amenity=shelter,drinking_water,pub,cafe",
    "nwr/natural=spring",
    "nwr/shop=convenience,supermarket",
    "nwr/railway=station,halt",
    "nwr/public_transport=station",
    "n/highway=bus_stop",
    "n/place=city,town,village,hamlet,suburb",
]

SETTLEMENT_PLACE_VALUES = {"city", "town", "village", "hamlet", "suburb"}


def categorise(tags: Mapping[str, str]) -> str | None:
    tourism = tags.get("tourism")
    amenity = tags.get("amenity")
    if tourism in ("camp_site", "camp_pitch"):
        return "campsite"
    if tourism == "wilderness_hut" or (amenity == "shelter" and tags.get("shelter_type") == "basic_hut"):
        return "bothy"
    if tourism == "alpine_hut":
        return "hut"
    if tourism == "hostel":
        return "hostel"
    if tourism == "guest_house":
        return "guesthouse"
    if tourism == "hotel":
        return "hotel"
    if amenity == "drinking_water" or tags.get("natural") == "spring":
        return "water"
    if tags.get("shop") in ("convenience", "supermarket"):
        return "shop"
    if amenity in ("pub", "cafe"):
        return amenity
    if tags.get("railway") in ("station", "halt") or (
        tags.get("public_transport") == "station" and tags.get("train") == "yes"
    ):
        return "station"
    if tags.get("highway") == "bus_stop":
        return "bus_stop"
    return None
