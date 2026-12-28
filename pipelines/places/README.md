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

## Running an import

Needs [osmium-tool](https://osmcode.org/osmium-tool/) on the `PATH` (`brew install osmium-tool` or `apt-get install osmium-tool`), the repo's Node dependencies (`pnpm install` at the root, for Wrangler) and, for `preview` and `production`, a Wrangler login or `CLOUDFLARE_API_TOKEN` with D1 edit rights.

```sh
uv run places-import --country gb --target local       # local D1 (run `pnpm db:migrate:local` first)
uv run places-import --country gb --target preview     # hiking-preview-places-gb
uv run places-import --country gb --target production  # hiking-places-gb
```

Options: `--extract <file.osm.pbf>` uses a file you already have instead of downloading, and `--allow-shrink` is explained below.

A UK run takes about a minute plus the download (2.3 GB):

1. **Download** `europe/united-kingdom-latest.osm.pbf` from Geofabrik into `$HIKING_DATA_CACHE/osm/` (default `~/.cache/hiking-data`). A cached copy is reused while it matches Geofabrik's published MD5.
2. **Filter** it with `osmium tags-filter` down to candidate places and the boundary relation (about 25 s).
3. **Extract** places as described above (about 20 s).
4. **Load** into D1 in two steps, so the live table is never half-empty:
   1. Generated SQL files fill `places_staging` through `wrangler d1 execute --file`. Values are inlined, statements stay under 90 KB (D1's limit is 100 KB) and files under 10 MB. A UK run is 5 files. They're kept in `$HIKING_DATA_CACHE/work/places-<cc>-sql/` for inspection.
   2. The job checks that `places_staging` has exactly the rows it generated. It also refuses to continue if the run has under 80% of the rows `places` has now, which more likely means a broken extract than real closures. Pass `--allow-shrink` when the drop is expected.
   3. One last file upserts the staged rows into `places` by `id`, deletes the IDs this run didn't see, empties `places_staging` and records the run in `import_runs`.
5. **Summary.** Prints counts by category: extracted, and in D1 after the swap.

Reruns are idempotent. Two runs against the same database at once would clash over `places_staging`, so the scheduled workflow uses a concurrency group.

## Scheduled runs

[`.github/workflows/places-pipeline.yml`](../../.github/workflows/places-pipeline.yml):

- **Pull requests and pushes to `main`** that touch this package run ruff and pytest.
- **Weekly, Mondays 04:17 UTC**, it imports the UK into production (`hiking-places-gb`), after the same checks pass.
- **By hand:** Actions → Places pipeline → Run workflow, with a target (`production` or `preview`) and an optional `allow_shrink`.

The import job installs osmium-tool and the repo's Node dependencies (for Wrangler), and uses the `CLOUDFLARE_API_TOKEN` secret. The PBF is cached with `actions/cache`, keyed on Geofabrik's MD5: the weekly run always downloads a fresh extract, but a retry the same day doesn't. Imports into the same database queue behind each other (concurrency group `places-import-<target>`) and are never cancelled mid-run.

## Development

Python 3.13 and [uv](https://docs.astral.sh/uv/). From this directory:

```sh
uv sync
uv run pytest
uv run ruff check && uv run ruff format --check
```

The tests build small OSM files (`tests/osm_fixtures.py`) and check what comes out of the extraction. Loading is tested against SQLite with the real `migrations/places-gb` applied (`tests/sqlite_database.py`), which also rejects statements over D1's size limit.
