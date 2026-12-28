"""The South Downs Way places-to-stay list, written for a quick check by someone who has walked it."""

from collections import Counter

import numpy as np

from .geo import haversine_m
from .places_categories import PLACES_TO_STAY

CATEGORY_LABELS = {
    "campsite": "Campsite",
    "bothy": "Bothy / hut",
    "hut": "Staffed hut",
    "hostel": "Hostel",
    "guesthouse": "B&B / guest house",
    "hotel": "Hotel",
}
SETTLEMENT_SEARCH_RADIUS_M = 3000


def render_south_downs_way_list(stays, settlements: list[dict], generated_on: str) -> str:
    """stays: NearbyPlace rows, already sorted by distance along the route."""
    settlement_points = np.array([[s["lon"], s["lat"]] for s in settlements])
    counts = Counter(place.category for place, _, _ in stays)
    lines = [
        "# South Downs Way: places to stay within 2 km",
        "",
        f"Generated {generated_on} from the OpenStreetMap UK extract (Geofabrik) by `uv run spike places`.",
        "Ordered by distance along the route from Winchester (km 0) to Eastbourne. The route line is OSM relation",
        "[77976](https://www.openstreetmap.org/relation/77976); the Alfriston inland alternative is not included.",
        "",
        "**What to check:** places you stayed at or know that are missing, places that have closed, wrong categories,",
        'and anything listed as near the route that\'s really a long way off it. "Off route" is the straight-line',
        "distance from the place to the nearest point on the trail, not the walking distance.",
        "",
        "| Category | Count |",
        "|---|---|",
        *[f"| {CATEGORY_LABELS[c]} | {counts.get(c, 0)} |" for c in PLACES_TO_STAY if counts.get(c, 0)],
        f"| **Total** | **{len(stays)}** |",
        "",
        "| km | Off route | Category | Name | Near | Website | OSM |",
        "|---:|---:|---|---|---|---|---|",
    ]
    for place, off_route_m, along_m in stays:
        lines.append(
            "| {km:.1f} | {off} | {category} | {name} | {near} | {website} | [{ref}]({osm_url}) |".format(
                km=along_m / 1000,
                off=f"{off_route_m / 1000:.1f} km" if off_route_m >= 100 else f"{off_route_m:.0f} m",
                category=CATEGORY_LABELS[place.category],
                name=_escape(place.name) if place.name else "*(no name in OSM)*",
                near=_nearest_settlement(place, settlements, settlement_points),
                website=_website_link(place.website),
                ref=place.source_ref.replace(":", " "),
                osm_url=f"https://www.openstreetmap.org/{place.source_ref.replace(':', '/')}",
            )
        )
    lines.append("")
    return "\n".join(lines)


def _nearest_settlement(place, settlements: list[dict], settlement_points: np.ndarray) -> str:
    distances = haversine_m((place.lon, place.lat), settlement_points)
    nearest = int(np.argmin(distances))
    return _escape(settlements[nearest]["name"]) if distances[nearest] <= SETTLEMENT_SEARCH_RADIUS_M else ""


def _website_link(url: str | None) -> str:
    if not url:
        return ""
    href = url if url.startswith("http") else f"https://{url}"
    label = href.split("//", 1)[-1].removeprefix("www.").rstrip("/")
    return f"[{_escape(label[:40])}]({href.replace(' ', '%20')})"


def _escape(text: str) -> str:
    return text.replace("|", "\\|")
