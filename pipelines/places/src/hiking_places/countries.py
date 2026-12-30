"""Countries the places job imports, all into the one shared places database.

Each country is one or more Geofabrik extracts. The UK, Portugal and Switzerland are whole-country extracts,
clipped to their OSM boundary. Spain, France and Italy are only the regions the D5 routes cross (the Caminos and
the Tour du Mont Blanc): regional extracts can't be clipped, since none holds the whole national boundary.
The USA is only the places along its long trails (PLAN D6): a corridor around their ways in 22 states' extracts.

New countries start with places to stay and water only (PLAN Q35, for the free plan's D1 write budget): shops,
cafés, pubs and stations are most of the rows and can follow later.

The order matters: a place in two countries' extracts (they overlap a little at borders) belongs to the first.
"""

from dataclasses import dataclass

from .corridor import Corridor

PLACES_TO_STAY_AND_WATER = frozenset({"campsite", "bothy", "hut", "hostel", "guesthouse", "hotel", "water"})
# The UK's categories from before the US: shelters and post offices are for the US trails only, so far.
UK_CATEGORIES = frozenset({*PLACES_TO_STAY_AND_WATER, "shop", "pub", "cafe", "station"})
# Along the US trails (PLAN D6): places to stay, shelters and water within 5 km, and resupply within 20 km.
US_TRAILS_CATEGORIES = frozenset({*PLACES_TO_STAY_AND_WATER, "shelter", "shop", "post_office"})
US_STATES = (
    "california", "oregon", "washington",
    "georgia", "north-carolina", "tennessee", "virginia", "west-virginia", "maryland", "pennsylvania",
    "new-jersey", "new-york", "connecticut", "massachusetts", "vermont", "new-hampshire", "maine",
    "new-mexico", "colorado", "wyoming", "idaho", "montana",
)  # fmt: skip
# The route relations of pipelines/routes/us-trails.json: the PCT, AT, CDT and JMT, and their variants (the AT's
# Approach Trail and the CDT's alternates). Repeated here, not read from there: the places import stays independent.
US_TRAIL_RELATION_IDS = (
    1225378, 156553, 921198, 1244828,
    20655392,
    7937900, 7896111, 7917427, 8082741, 7920292, 8067605, 967525, 1330516,
    8094418, 8094502, 8367261, 1330433, 1330432, 8107272, 8034122, 7873429,
)  # fmt: skip
US_TRAILS = Corridor(
    US_TRAIL_RELATION_IDS, radius_m=5_000, radius_m_by_category={"shop": 20_000, "post_office": 20_000}
)


@dataclass(frozen=True)
class Country:
    code: str  # ISO 3166-1 alpha-2, lower case, as stored in places.country
    geofabrik_regions: tuple[str, ...]  # e.g. ("europe/spain/galicia", …): each region's folder and source name
    categories: frozenset[str] = UK_CATEGORIES
    # Only the places along these trails, instead of everything inside the country's boundary (corridor.py).
    corridor: Corridor | None = None
    # Its rows are also in a partial index of their own (places_<code>_category_lat_lon), so lookups along its routes
    # never read other countries' rows at the same latitudes. Each change then writes one more index entry.
    own_index: bool = False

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
        Country(
            "us",
            tuple(f"north-america/us/{state}" for state in US_STATES),
            US_TRAILS_CATEGORIES,
            corridor=US_TRAILS,
            own_index=True,
        ),
    )
}
