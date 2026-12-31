# Places import job

Imports places to stay and other points of interest from OpenStreetMap into the places D1 database (PLAN.md 1.5 and 1.7, data tracks D2 and D5). Every country shares that one database, `hiking-places-gb` (the name is historical: the UK came first), because D1's free plan allows only 10 databases. Each row has a `country`. Places are an independent dataset: nothing here knows about routes.

The table it writes is documented in [docs/schema.md](../../docs/schema.md#places).

## What it does

The countries are in `src/hiking_places/countries.py`, each one or more Geofabrik extracts:

| Country | Extracts | Categories |
|---|---|---|
| `gb` | `europe/united-kingdom` | every category but the US trails' shelters and post offices |
| `es` | the regions the Caminos cross: `galicia`, `asturias`, `cantabria`, `pais-vasco`, `navarra`, `la-rioja`, `castilla-y-leon` | places to stay and water |
| `pt` | `europe/portugal` | places to stay and water |
| `fr` | `aquitaine` (the Caminos' start), `rhone-alpes` (the Tour du Mont Blanc) | places to stay and water |
| `it` | `nord-ovest` (Valle d'Aosta) | places to stay and water |
| `ch` | `europe/switzerland` | places to stay and water |
| `us` | 22 states along the long trails (`north-america/us/california` …), **only within a corridor of the trails** (PLAN D6): the PCT, AT, CDT and JMT and their variants | places to stay, shelters and water within 5 km; shops and post offices (resupply) within 20 km. About 9,300 places |

New countries start with places to stay and water only (PLAN Q35): shops, cafés, pubs and stations are most of the rows, and the free plan's write budget fills slowly. For each country:

1. **Categorise.** Keeps the OSM objects whose tags match a category in `src/hiking_places/categories.py`: campsite (`tourism=camp_site`, not pitches), bothy, hut, hostel, guesthouse, hotel, water, shop, pub, cafe and station, and for the US trails shelter (`amenity=shelter` you can sleep in, like the Appalachian Trail's lean-tos; not picnic, bus or other day shelters) and post office (thru-hikers mail themselves food). Bus stops are left out for now.
2. **Locate.** Points stay where they are. Areas (60% of places to stay) are stored at their centroid.
3. **Clip to the country.** Geofabrik extracts include a buffer across borders, so places outside the country's OSM boundary (`boundary=administrative`, `admin_level=2`, `ISO3166-1=<CC>`, read from the same extract) are dropped. When that boundary can't be built, the run warns and keeps every place unclipped: a regional extract never holds the whole country's boundary, and Spain's and France's reach outside their extracts (maritime borders, overseas territories). Clipping removes under 0.5% of places where it works ([`docs/research/d5-spike-findings.md`](../../docs/research/d5-spike-findings.md) §5).
   - **Or keep only the places along trails.** A country can be scoped to a corridor instead (`Country.corridor`, `corridor.py`): the places within a distance of the ways of some route relations, with their stages and variants. The USA's long trails cross 22 states, and nearly everything in them is far from a trail ([`docs/research/d6-spike-findings.md`](../../docs/research/d6-spike-findings.md) §3). Each category can have its own distance: resupply shops lie further off a trail than its campsites. The trails' ways come from the same extracts (`osmium getid` of their relations, a few MB a state), so the import never reads the routes data. The corridor only filters what's imported: places store no route IDs. Such a country isn't clipped to its boundary.
4. **Merge obvious duplicates.** Places with the same category and name (ignoring case and spacing) within 300 m become one. Shops and cafes must be within 50 m, because chains (Co-op, Costa) put same-named branches a few hundred metres apart. The one with the most detail survives, and it takes any website or attributes it lacks from the others. Unnamed places are never merged.
5. **Keep the details.** `website` is the first of the `website`, `contact:website` and `url` tags. Other useful tags (fee, capacity, opening hours, phone, reservation, …) go in `attributes`.

## Running an import

Needs [osmium-tool](https://osmcode.org/osmium-tool/) on the `PATH` (`brew install osmium-tool` or `apt-get install osmium-tool`), the repo's Node dependencies (`pnpm install` at the root, for Wrangler) and, for `preview` and `production`, a Wrangler login or `CLOUDFLARE_API_TOKEN` with D1 edit rights.

```sh
uv run places-import --country gb --target local       # local D1 (run `pnpm db:migrate:local` first)
uv run places-import --country gb --country es --country pt --country fr --country it --country ch \
  --target production --dry-run                         # what the scheduled run would change, writing nothing
```

A run owns the countries it's given: it reads, changes and deletes only their rows. The scheduled run always takes every country together, in the order of `countries.py`, so a place in two countries' extracts (they overlap a little at borders) always belongs to the first.

`--target preview` writes to `hiking-preview-places-gb`, which shares the account's daily D1 limits with production, so only run it when a preview needs fresher data.

Options:

- `--dry-run` reads the live places, prints the diff and its estimated cost, and writes nothing. It's safe against production at any time.
- `--max-rows-written N` (default 40,000) caps a run's estimated D1 rows written; see [Write budget](#write-budget).
- `--allow-shrink` loads a run that deletes over 20% of the live places (see below).
- `--only-if-due` skips the run, before downloading anything, unless the last one stopped at its budget (`partial`), the countries or extracts changed, or the last full run was a week ago. The daily schedule uses it.

A UK run takes about two minutes plus the download (2.3 GB). All six countries download 5.3 GB and take about four minutes more.

1. **Download** each extract (e.g. `europe/united-kingdom/united-kingdom-latest.osm.pbf`) from Geofabrik into `$HIKING_DATA_CACHE/osm/` (default `~/.cache/hiking-data`). A cached copy is reused while it matches Geofabrik's published MD5. The MD5 is fetched with curl and retried 3 times with backoff (`http_fetch.py`), since urllib's IPv6-first connections sometimes fail on GitHub's runners.
2. **Filter** each with `osmium tags-filter` down to candidate places and the boundary relation (about 25 s). For a corridor country, also cut out its trails' relations (`osmium getid`), and with `--delete-extracts` delete the download once both are cut, so the 22 US states (6.3 GB) never sit on a runner's disk at once. Filtering and cutting all 22 takes about 100 s.
3. **Extract** places as described above (about 20 s).
4. **Diff** against what's live. Every country shares one database (`hiking-places-gb`, a historical name), and each row has a `country`. A run reads, changes and deletes only its own countries' rows. The job reads them in pages of 10,000, in `id` order (about 160,000 rows read for the UK, against D1's free 5 million a day), and compares each with the fresh run, ignoring `imported_at`. Attributes are compared as JSON objects, so key order doesn't matter. That gives three lists, each in `id` order:
   - **deletes:** IDs in D1 that the run didn't see
   - **updates:** IDs in both whose stored columns differ, including `source_updated_at`, so any OSM edit to the object counts
   - **inserts:** IDs new to D1
5. **Check.** The job refuses to write anything if the deletes would remove more than 20% of the live places, which more likely means a broken extract than real closures. Pass `--allow-shrink` when the drop is expected.
6. **Write** only those changes, through `wrangler d1 execute --file`: deletes as `DELETE … WHERE id IN (…)`, then updates and inserts as `INSERT … ON CONFLICT (id) DO UPDATE`. Changed rows get the run's start time as `imported_at`, and unchanged rows keep theirs. Values are inlined, statements stay under 90 KB (D1's limit is 100 KB) and files under 10 MB. The files are kept in `$HIKING_DATA_CACHE/work/places-sql/` until the next run. The last statement records the run in `import_runs`, so a failed write leaves no run behind. Each remote file import is atomic: if it fails, D1 rolls that file back. A diff big enough to need several files can be left part-applied if a later file fails, which the next run's diff simply picks up.
7. **Summary.** Prints counts by category (extracted, and live before the run), then the changes found and written. Remote writes also print the rows written D1 reports.

A run that finds nothing changed costs only the reads and the `import_runs` row. Reruns are idempotent.

### Write budget

The free plan allows 100,000 D1 rows written a day across the account, and index entries count. The job estimates a run's cost as:

- **3 rows per change** (insert, update or delete): the row, its primary key index entry and its `places_category_lat_lon` entry. That overstates updates that leave `category`, `lat` and `lon` alone.
- **4 rows per change for the US**, whose rows are also in their own partial index (`places_us_category_lat_lon`, `Country.own_index`), which keeps lookups along the US trails off European rows at the same latitudes.
- **2 rows** for the `import_runs` row and its index entry.

Measured on local D1 (Miniflare's `meta.rows_written`), with the statements the job generates: an insert costs 3 rows, an update 2 (even when `category` changes) and a delete 1, so the estimate errs high. The run record's `row_count` is worked out from the diff rather than with `COUNT(*)`, which would read every row again.

One day of UK OSM edits came to about 300 changes (14 deletes, 249 updates and 40 inserts between the 27 and 28 December 2026 extracts, an estimated 911 rows written), so a weekly run should stay well under 10,000. When a diff costs more than `--max-rows-written`, the job writes the changes that fit, in a fixed order (all deletes, then updates, then inserts, each by `id`), and records the run as `partial`, with the number of changes left in `import_runs.pending_changes`. There's no queue: the next run diffs again and carries on where this one stopped. A full UK load from empty (about 158,000 inserts, 474,000 rows written) would take 12 runs at the default budget.

## Scheduled runs

[`.github/workflows/places-pipeline.yml`](../../.github/workflows/places-pipeline.yml):

- **Pull requests and pushes to `main`** that touch this package run ruff and pytest.
- **Daily at 04:17 UTC**, two jobs import into production, after the same checks pass, each only when it's due (`--only-if-due`, judged by the latest run of the same extracts): the UK and Europe (`gb es pt fr it ch`, a 40,000-row budget), and the places along the US trails (`us`, a 20,000-row budget while Europe's first load still catches up alongside it, with `--delete-extracts`). They queue behind each other, never at once. While a new country's first load is catching up, each day's run stops at its budget (`partial`) and the next day's carries on. Once a run finishes everything, the next one waits a week. Each run reads every live place once (about 158,000 rows now, about 290,000 once the new countries have loaded). A day it isn't due costs one small query.
- **By hand:** Actions → Places pipeline → Run workflow, or `gh workflow run places-pipeline.yml -f target=production`. Inputs: `countries` (`uk-and-europe`, the default, `us-trails` or `both`), `target` (`production` or `preview`), `dry_run`, `max_rows_written` (default 40,000; pass it for the US job too) and `allow_shrink`. It always runs, due or not.

Preview (`hiking-preview-places-gb`) is never imported on a schedule, because it shares the account's daily D1 limits with production. Run it by hand when a preview needs fresher places; a dry run first shows what it would cost.

The import job installs osmium-tool and the repo's Node dependencies (for Wrangler), and uses the `CLOUDFLARE_API_TOKEN` secret. The UK extract is cached with `actions/cache`, keyed on Geofabrik's MD5: each day's run downloads a fresh one, but a retry the same day doesn't (the routes import reuses this cache too). The other extracts are downloaded every run, since they change daily and would crowd the repository's 10 GB cache. Imports into the same database queue behind each other (concurrency group `places-import-<target>`) and are never cancelled mid-run.

## Development

Python 3.13 and [uv](https://docs.astral.sh/uv/). From this directory:

```sh
uv sync
uv run pytest
uv run ruff check && uv run ruff format --check
```

The tests build small OSM files (`tests/osm_fixtures.py`) and check what comes out of the extraction. Loading is tested against SQLite with the real `migrations/places-gb` applied (`tests/sqlite_database.py`), which also rejects statements over D1's size limit.
