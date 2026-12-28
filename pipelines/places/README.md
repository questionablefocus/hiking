# Places import job

Imports places to stay and other points of interest from OpenStreetMap into the per-country `places-<cc>` D1 databases (PLAN.md 1.5 and 1.7, data track D2). Places are an independent dataset: nothing here knows about routes.

The table it writes is documented in [docs/schema.md](../../docs/schema.md#places).

## What it does

For each country (only `gb` so far, in `src/hiking_places/countries.py`):

1. **Categorise.** Keeps the OSM objects whose tags match a category in `src/hiking_places/categories.py`: campsite (`tourism=camp_site`, not pitches), bothy, hut, hostel, guesthouse, hotel, water, shop, pub, cafe and station. Bus stops are left out for now.
2. **Locate.** Points stay where they are. Areas (60% of places to stay) are stored at their centroid.
3. **Clip to the country.** Geofabrik extracts include a buffer across borders, so places outside the country's OSM boundary (`boundary=administrative`, `admin_level=2`, `ISO3166-1=<CC>`, read from the same extract) are dropped. The extraction stops if that boundary is missing.
4. **Merge obvious duplicates.** Places with the same category and name (ignoring case and spacing) within 300 m become one. Shops and cafes must be within 50 m, because chains (Co-op, Costa) put same-named branches a few hundred metres apart. The one with the most detail survives, and it takes any website or attributes it lacks from the others. Unnamed places are never merged.
5. **Keep the details.** `website` is the first of the `website`, `contact:website` and `url` tags. Other useful tags (fee, capacity, opening hours, phone, reservation, …) go in `attributes`.

## Development

Python 3.13 and [uv](https://docs.astral.sh/uv/). From this directory:

```sh
uv sync
uv run pytest
uv run ruff check && uv run ruff format --check
```

The tests build small OSM files (`tests/osm_fixtures.py`) and check what comes out of the extraction.
