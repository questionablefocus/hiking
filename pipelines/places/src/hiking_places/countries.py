"""Countries the places job can import. Each one is a Geofabrik extract, clipped to the country's OSM boundary."""

from dataclasses import dataclass


@dataclass(frozen=True)
class Country:
    code: str  # ISO 3166-1 alpha-2, lower case, as in the places-<code> database name
    geofabrik_region: str  # the Geofabrik region, e.g. europe/united-kingdom: its folder and the run's source name

    @property
    def iso3166_1(self) -> str:
        return self.code.upper()


COUNTRIES = {
    # The UK extract covers Great Britain and Northern Ireland, plus a buffer that the boundary clip removes.
    "gb": Country(code="gb", geofabrik_region="europe/united-kingdom"),
}
