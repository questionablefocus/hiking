"""Countries the places job imports, all into the one shared places database.

Each country is one or more Geofabrik extracts. The UK, Portugal and Switzerland are whole-country extracts,
clipped to their OSM boundary. Spain, France and Italy are only the regions the D5 routes cross (the Caminos and
the Tour du Mont Blanc): regional extracts can't be clipped, since none holds the whole national boundary.

New countries start with places to stay and water only (PLAN Q35, for the free plan's D1 write budget): shops,
cafés, pubs and stations are most of the rows and can follow later.

The order matters: a place in two countries' extracts (they overlap a little at borders) belongs to the first.
"""

from dataclasses import dataclass

from .categories import CATEGORIES
from .corridor import Corridor

PLACES_TO_STAY_AND_WATER = frozenset({"campsite", "bothy", "hut", "hostel", "guesthouse", "hotel", "water"})


@dataclass(frozen=True)
class Country:
    code: str  # ISO 3166-1 alpha-2, lower case, as stored in places.country
    geofabrik_regions: tuple[str, ...]  # e.g. ("europe/spain/galicia", …): each region's folder and source name
    categories: frozenset[str] = frozenset(CATEGORIES)
    # Only the places along these trails, instead of everything inside the country's boundary (corridor.py).
    corridor: Corridor | None = None

    @property
    def iso3166_1(self) -> str:
        return self.code.upper()


COUNTRIES = {
    country.code: country
    for country in (
        # The UK extract covers Great Britain and Northern Ireland, plus a buffer that the boundary clip removes.
        Country("gb", ("europe/united-kingdom",)),
        Country(
            "es",
            tuple(
                f"europe/spain/{region}"
                for region in (
                    "galicia",
                    "asturias",
                    "cantabria",
                    "pais-vasco",
                    "navarra",
                    "la-rioja",
                    "castilla-y-leon",
                )
            ),
            PLACES_TO_STAY_AND_WATER,
        ),
        Country("pt", ("europe/portugal",), PLACES_TO_STAY_AND_WATER),
        Country("fr", ("europe/france/aquitaine", "europe/france/rhone-alpes"), PLACES_TO_STAY_AND_WATER),
        Country("it", ("europe/italy/nord-ovest",), PLACES_TO_STAY_AND_WATER),
        Country("ch", ("europe/switzerland",), PLACES_TO_STAY_AND_WATER),
    )
}
