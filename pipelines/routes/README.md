# Routes pipeline

The route import job (PLAN Data tracks D1 and D3): every national, regional and international hiking route in the UK extract (`nwn`, `rwn`, `iwn` relations; local `lwn` routes come later) → continuous lines → walking distance → Copernicus elevation profile → `core.routes` rows and R2 objects. It's the production version of the route code in [`data-spike/`](../../data-spike/), following [`data-spike/FINDINGS.md`](../../data-spike/FINDINGS.md) §7. The tables it writes are described in [`docs/schema.md`](../../docs/schema.md).

## Running it

Needs [uv](https://docs.astral.sh/uv/), [osmium-tool](https://osmcode.org/osmium-tool/) and GDAL's command-line tools (for `gdalbuildvrt`), plus the repo's Node dependencies (`pnpm install` at the root), because it loads data with the repo's pinned Wrangler. On macOS:

```sh
brew install osmium-tool gdal
cd pipelines/routes
uv sync
uv run routes-import --config pilot-routes.json --target local
```

| Target | D1 database | R2 bucket | Needs |
|---|---|---|---|
| `local` | `CORE_DB` in `.wrangler/state` (what `pnpm dev` reads) | `hiking-assets`, local | `pnpm db:migrate:local` first |
| `preview` | `hiking-preview-core` | `hiking-preview-assets` | `wrangler login` or `CLOUDFLARE_API_TOKEN` |
| `production` | `hiking-core` | `hiking-assets` | the same; normally run by CI |
| `seed` | none: writes [`fixtures/seed/routes/`](../../fixtures/seed/routes/) (or `--seed-dir`) | | nothing; for the app's dev, test and preview loaders. Always just the 9 pilot routes. |

Add `--configured-only` to import just the routes the config lists (the 9 pilots, about 100 rows) instead of all of them (about 1,100 rows): handy for a quick local run.

Downloads are cached in `~/.cache/hiking-data/` (override with `--cache-dir` or `HIKING_DATA_CACHE`): the Geofabrik UK extract (2.3 GB, replaced when Geofabrik's published md5 changes) and the Copernicus tiles the routes cross (71 tiles, 1.2 GB, never change). With those cached, a full UK run takes about 4 minutes of compute on a laptop (2.1 GB of memory at peak), then the uploads.

A run:
1. downloads the extract (if it changed), reads every hiking/foot route relation's tags and members (`osmium tags-filter`), and **plans** the run (`discovery.py`): which relations are routes, which are their stages and variants, and which are excluded;
2. cuts those relations out with `osmium getid --add-referenced` and stitches each route, its stages (direct stage sub-relations) and its variants (relations it lists with a non-main role, plus `variant_relation_ids` from the config) into lines, walked in the route's direction and numbered by where they start along it. Variant *ways* inside a route relation (ways with an `alternative`-style role but no relation of their own, such as the South West Coast Path's 108 and the Coast to Coast's 56) are intentionally not imported yet: they have no ID to key a row on;
3. downloads the Copernicus tiles they cross and samples a profile every 25 m;
4. writes the rows as SQL and the R2 objects (`routes/osm-relation-<id>/geometry.geojson` simplified to 10 m, and `…/profile.json`) to `~/.cache/hiking-data/work/routes-import/`;
5. uploads the objects whose content changed (a manifest at `routes/_manifest.json` in the bucket holds every object's SHA-256; delete it to force a full upload), loads the SQL with `wrangler d1 execute --file` (upsert by ID, writing only rows that changed; delete what dropped out; record aliases for recreated relations and old slugs; log the run in `import_runs`), checks the name search index (rebuilding it only if it drifted), then deletes the objects of routes that dropped out and saves the new manifest.

It's idempotent: running it twice leaves the same rows. A run with nothing changed writes about 2,300 D1 rows (the staging table) instead of re-writing every route; the first UK run measured 10,290. Slugs are deterministic: configured routes take theirs from the config, other routes are named after their OSM `name` (or `ref`), stages and variants after their own name (prefixed with the route's slug), and any clash gets the relation ID appended. Slugs are given out to the configured routes' families first, so adding routes never changes a pilot slug; the newcomer gets the relation ID instead. (Appending a county would need admin boundaries, which the job doesn't read.)

### Routes, stages and variants

- A relation listed by another with a main role is that route's **stage**, unless its network is a *different* one of `iwn`/`nwn`/`rwn`: the West Highland Way is a main member of the International Appalachian Trail (`iwn`) but stays a national route of its own. Children with other networks (`lwn` sections, untagged parts) are stages.
- A relation listed with any other role (e.g. `alternative`) is a **variant**.
- When several routes list the same relation, the first claims it (configured routes first, then by ascending relation ID), so every relation is at most one row. Nested parts of a stage stay inside it.
- A route without a configured start is walked from the outer end of its first main member way (the end not shared with the next way), since OSM member order usually starts at one end. The `from`/`to` tags are place names, which would need geocoding.

### Exclusions and the quality report

Each run writes `quality-report.md` to the work folder (and, in GitHub Actions, to the run's summary page and an artifact): rows by route network and kind, what was excluded, and what was imported with problems.

- **Excluded**: relations in the config's `exclude` list, relations with neither a name nor a ref, routes with no ways in the extract, and routes whose holes add up to more than their walked length (mostly bits of long routes that cross the extract's edge). Configured routes are never excluded: if one can't be stitched, the run fails.
- **Imported, and listed in the report**: routes that don't join into one line, more than 5 pieces, holes over 1 km, a walked distance more than 10% off the OSM `distance` tag, and names filled in from the `ref` or the parent route. The rows' `piece_count`, `max_gap_m` and `distance_official_m` let the app judge them too.

## The config

[`pilot-routes.json`](./pilot-routes.json) holds the extract, the networks to import (`discover.networks`), an `exclude` list (`{relation_id, reason}`) and **overrides** for specific routes (the 9 pilots). For each overridden route: the public `slug`, the top-level OSM `relation_id`, any `variant_relation_ids` the relation doesn't list itself, and the official `start` and `end`, which set the walking direction. A run warns when the stitched line starts or ends more than 1 km from them. The Coast to Coast's start was corrected to the beach at St Bees, where the OSM line begins (St Bees Promenade, [way 354097967](https://www.openstreetmap.org/way/354097967)); the spike's point was 2 km out to sea.

## How climb is worked out

Heights come from Copernicus GLO-30, each tile read at its native resolution, sampled bilinearly every 25 m along the full-resolution line. The profile is stored **unsmoothed**. Holes in the height data are interpolated along the profile, never filled from OSM `ele` tags.

Climb uses a **3 m hysteresis threshold**: keep a reference height, and count a rise or fall only once the height has moved 3 m from it, then move the reference to that height. Small wobbles in the DEM never add up, while real highs and lows are kept. Against LDWA's figures for all 9 pilot routes this gives a 3.9% mean and 1.5% median error (FINDINGS §3). Climb is summed piece by piece, so jumps across gaps and ferries never count. The app uses the same rule on stretches of the stored profile, so stage totals add up to the route's.

## Layout

| Module | What it does |
|---|---|
| `cli.py`, `importer.py` | The `routes-import` command and the run from config to files. |
| `config.py` | Reads the run config. |
| `discovery.py` | Plans the run: routes, their stages and variants, exclusions. |
| `quality.py` | The data quality report. |
| `download.py`, `extract.py` | Cached, md5-checked downloads; `osmium getid` for the run's relations. |
| `osm_model.py` | Reads ways (with node locations) and relations from an OSM file. |
| `stitching.py` | Joins ways into walkable pieces in walking order, with holes and ferries as typed gaps. |
| `route_family.py` | A route with its stages and variants, oriented and ordered along it. |
| `geo.py` | Geodesic distances, and a UTM projection for working in metres. |
| `dem.py`, `elevation.py` | Copernicus tiles and height lookup; the 25 m profile and the 3 m climb rule. |
| `route_rows.py`, `slugs.py`, `r2_objects.py` | The `core.routes` row, its slug, and its two R2 objects. |
| `d1_import.py`, `publish.py` | The import SQL, and loading it all with Wrangler. |
| `seed.py` | `--target seed`: the run as files for the app's seed loaders. |

## Development

The tests use small OSM fixtures, a synthetic DEM and SQLite with the real `migrations/core`, so they need no downloads or Cloudflare access.

```sh
uv run pytest             # tests
uv run ruff check --fix   # lint
uv run ruff format        # format
```

CI (`.github/workflows/routes-pipeline.yml`) runs `ruff check`, `ruff format --check` and `pytest` on every PR that touches `pipelines/routes/`.

Data © OpenStreetMap contributors (ODbL). Elevation produced using Copernicus WorldDEM-30 © DLR e.V. 2010–2014 and © Airbus Defence and Space GmbH 2014–2018, provided under COPERNICUS by the European Union and ESA.
