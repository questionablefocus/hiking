# Routes pipeline

The route import job (PLAN Data tracks D1 and D3): every national, regional and international hiking route in the UK extract (`nwn`, `rwn`, `iwn` relations; local `lwn` routes come later) → continuous lines → walking distance → Copernicus elevation profile → `core.routes` rows and R2 objects. It follows the design from the Phase 0 spike ([`docs/research/phase-0-spike-findings.md`](../../docs/research/phase-0-spike-findings.md) §7). The tables it writes are described in [`docs/schema.md`](../../docs/schema.md).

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
| `seed` | none: writes [`fixtures/seed/routes/`](../../fixtures/seed/routes/) (or `--seed-dir`) | | nothing; for the app's dev, test and preview loaders. Just the configured routes. The committed seed holds the 9 pilots; a seed written now would add the GM Ringway, and the app's tests count 9 routes. |

Add `--configured-only` to import just the routes the config lists (the 9 pilots and the GM Ringway, about 120 rows) instead of all of them (about 1,100 rows): handy for a quick local run.

Downloads are cached in `~/.cache/hiking-data/` (override with `--cache-dir` or `HIKING_DATA_CACHE`): the Geofabrik UK extract (2.3 GB, replaced when Geofabrik's published md5 changes) and the Copernicus tiles the routes cross (71 tiles, 1.2 GB, never change). With those cached, a full UK run takes about 4 minutes of compute on a laptop (2.1 GB of memory at peak), then the uploads.

A run:
1. downloads the extracts (each only if it changed), reads every hiking/foot route relation's tags and members (`osmium tags-filter`), and **plans** the run (`discovery.py`): which relations are routes, which are their stages and variants, and which are excluded;
2. cuts those relations out of each extract with `osmium getid --add-referenced`, merges the pieces and stitches each route, its stages (direct stage sub-relations) and its variants (relations it lists with a non-main role, plus `variant_relation_ids` from the config) into lines, walked in the route's direction and numbered by where they start along it. Variant *ways* inside a route relation (ways with an `alternative`-style role but no relation of their own, such as the South West Coast Path's 108 and the Coast to Coast's 56) are intentionally not imported yet: they have no ID to key a row on;
3. downloads the Copernicus tiles they cross and samples a profile every 25 m;
4. groups routes that OSM keeps apart under the main route they belong to (`route_grouping.py`, see [Route families by name](#route-families-by-name));
5. writes the rows as SQL and the R2 objects (`routes/osm-relation-<id>/geometry.geojson` simplified to 10 m, `…/profile.json`, and for a row over 200 km its line in 50 km sections along it, `…/along/<n>.json`, for the app's places lookups) to `~/.cache/hiking-data/work/routes-import/`;
6. reads the live `routes` rows of its countries (those of its extracts; rows passing through none of them belong to another config's run and are never touched) and the aliases from D1 and works out the changes (`d1_diff.py`), then applies as many as fit the run's write budget: uploads the R2 objects whose content changed (a manifest at `routes/_manifest.json` holds every object's SHA-256; delete it to force a full upload), loads the changes with `wrangler d1 execute --file`, records the run in `import_runs`, deletes the objects of removed routes and checks the name search index. Last, it writes the browsing overview the app reads (every main route's summary and its line simplified to 50 m, and every row's walking time, under `overview/` in the same bucket; formats in [`docs/schema.md`](../../docs/schema.md#the-browsing-overview-r2)), only when it changed. Routes outside the run's countries are kept in the overview as the current one has them. `--dry-run` stops after reporting the changes.

It's idempotent: a run with nothing to change writes only its `import_runs` row and uploads nothing.

### D1 write budget

The account is on Cloudflare's free plan: D1 allows **100,000 rows written a day** across every database (production and preview together), resetting at 00:00 UTC, and imports get about 60,000 of that. So the import writes only what changed, and each run has a budget, `--max-rows-written` (default **20,000**; the workflow input `max_rows_written`).

- Changes are applied one route family at a time, in a fixed order: removed routes first (stages and variants before their route), then changed families with `nwn` routes first, then `iwn`, then `rwn`, by relation ID; within a family the route comes before its stages and variants, and rows nested under a stage belong to its route's family. A run stops before the first family that would go over the budget, so it never leaves a stage without its route or a family half-written.
- A run that stops early is recorded in `import_runs` as `partial`, with `pending_changes`; the next run carries on from the live data. The workflow runs each config weekly (`pilot-routes.json` on Mondays, `international-routes.json` on Tuesdays, `us-trails.json` on Wednesdays, 05:17 UTC), so no two share a day's budget; a change bigger than one budget can be finished sooner with extra `workflow_dispatch` runs, at most one per UTC day.
- The R2 objects of rows still pending aren't uploaded yet, so a row never points at objects newer than itself.

D1 counts the row plus each index entry a write touches, and the FTS triggers write to `routes_fts`'s shadow tables. The estimates used for the budget (`ESTIMATED_ROWS_WRITTEN` in `d1_diff.py`):

| Statement | Estimated rows written | Why |
|---|---|---|
| Insert a route row | 8 | the row, 4 index entries (primary key, slug, bbox, parent), ~3 for the FTS insert trigger |
| Delete a route row | 8 | the same in reverse |
| Update a route row | 1 + 2 per changed index + 6 if `name`, `local_name` or `ref` changed | only the changed columns are set, so untouched indexes and the FTS trigger don't fire |
| Alias row, parked slug, `import_runs` row | 2–4 | |

The first measured run (before this design) wrote 10,290 rows to re-load 1,143 unchanged rows through a staging table and rebuild the search index, roughly 4 rows per row upsert plus about 1 per row for the index rebuild, which these estimates follow with some margin. Each load prints Wrangler's own count of rows written, to check them against.

### Routes, stages and variants

- A relation listed by another with a main role is that route's **stage**, unless its network is a *different* one of `iwn`/`nwn`/`rwn`: the West Highland Way is a main member of the International Appalachian Trail (`iwn`) but stays a national route of its own. Children with other networks (`lwn` sections, untagged parts) are stages.
- A relation listed with any other role (e.g. `alternative`) is a **variant**.
- A route whose only stage is the whole route (within 1% of its length) has no stage rows: the Tour du Mont Blanc's relation holds just its "Itinéraire principal", which would repeat it.
- When several routes list the same relation, the first claims it (configured routes first, then by ascending relation ID), so every relation is at most one row. Nested parts of a stage stay inside it.
- Stages and variants are numbered by where they start along their route. A loop's line can start anywhere on it, so a loop's are numbered round it from the start of its first-listed stage (for a configured loop, the stage nearest its configured start).
- A route without a configured start is walked from the outer end of its first main member way (the end not shared with the next way), since OSM member order usually starts at one end. The `from`/`to` tags are place names, which would need geocoding.

### Route families by name

In OSM, a route's sections, links and alternatives are often relations of their own, not members of the main relation, so the plan makes each one a route: on production, 46 such routes cluttered the main list. Once every row is built, `route_grouping.py` puts them under their main route.

**Which main route.** A route is a candidate when its name is a main route's name followed by a separator (` (`, ` - `, ` – `, `: `, `,`, `/`) or a linking word (`Link`, `Spur`, `Alternative`, `Diversion`, `Extension`, `Section` and so on), ignoring case, apostrophes, full stops and the style of dash ("Saint" matches "St"). The longest matching main name wins. Its line must touch the main route's family: an end within 300 m of the main line or of one of its stages or variants (including ones grouped in the same run, so a link off a link is found), or at least half its length within 50 m of the main line. "Forest Way (Sussex)" is 58 km from the Forest Way, so it stays a route of its own.

**Where under it**, the first that applies:

1. **Merged** into one of the main route's OSM stages that it duplicates: the same name apart from how numbers are written, and each line at least 98% within 50 m of the other. The Capital Ring has Sections 01–15 as OSM stages, and each section again as a relation of its own that adds its station links. The duplicate row is deleted, its own stages and variants move under the stage, and its ID becomes an alias of the stage (`route_aliases`). The stage takes the duplicate's slug when the stage's own is that slug plus its relation ID (`capital-ring-section-03-6084014` becomes `capital-ring-section-03`) or the main route's slug followed by it (`london-outer-orbital-path-london-loop-section-1` becomes `london-loop-section-1`), and its old slug redirects (`route_slug_aliases`); otherwise the duplicate's slug redirects to the stage.
2. An **alternative or link** (`variant`) when what the name adds has a word like `link`, `spur`, `diversion` or `alternative`, or when less than 80% of it lies within 50 m of the main line.
3. A **stage of the main route** when the route has no OSM stages, or when less than 20% of it overlaps them. Saint Cuthbert's Way has an OSM stage for one half, and a route of its own for the other.
4. A **stage of the OSM stage** that holds at least half of it: two levels. The Three Choirs Way's sections lie inside its three 52 km legs.
5. Otherwise (it lies across the OSM stages) an alternative.

A parent that gains stages has all of them renumbered by where their middles fall along it (round a loop, from the stage numbered first already). New variants are numbered after its own. Grouped rows keep their IDs and slugs and change only `kind`, `parent_id` and `position`, so links to them keep working, and they drop out of the browsing overview, which lists main routes only. A grouped route keeps its own stages and variants under it. When a family is loaded, rows nested under a stage go in the same unit as their main route.

The config's `group_overrides` correct it, one entry per route: `{relation_id, reason}` plus `parent_relation_id` (group it under that route, whatever its name), or `kind`: `"route"` (keep it on its own), `"stage"` or `"variant"`. A route given a parent is still merged into an OSM stage it duplicates. The London LOOP's sections are named "London LOOP (Section 1)" and so on, which doesn't extend "London Outer Orbital Path", so `pilot-routes.json` gives each its parent and they merge into the LOOP's stages; it also places three alternatives whose names don't match ("London Loop Diversion", "Chiltern Heritage Trail Temporary Diversion" and "EHW - Alternatives"), and the three E2 pieces tagged `nwn` that sit inside the E2 west's UK relation ("E2", "E2 connector hiking trail", "E2 hiking trail Birmingham"), which the network rule above otherwise keeps as routes of their own. The quality report lists every merge, grouping and move, with its reason, the distance of the nearest end from the parent's line and the share alongside it, and every name match left on its own (`route_grouping_report.py`).

### Exclusions and the quality report

Each run writes `quality-report.md` to the work folder (and, in GitHub Actions, to the run's summary page and an artifact): rows by route network and kind, what was excluded, and what was imported with problems.

- **Excluded**: relations in the config's `exclude` list, relations with neither a name nor a ref, routes with no ways in the extract, and routes whose holes add up to more than their walked length (mostly bits of long routes that cross the extract's edge). Configured routes are never excluded: if one can't be stitched, the run fails.
- **Imported, and listed in the report**: routes that don't join into one line, more than 5 pieces, holes over 1 km, a walked distance more than 10% off the OSM `distance` tag, and names filled in from the `ref` or the parent route. The rows' `piece_count`, `max_gap_m` and `distance_official_m` let the app judge them too.

## The config

[`pilot-routes.json`](./pilot-routes.json) holds the extracts, the networks to import (`discover.networks`), an `exclude` list (`{relation_id, reason}`), `group_overrides` (see [Route families by name](#route-families-by-name)) and **overrides** for specific routes (the 9 pilots, and the GM Ringway: see below). For each overridden route: the public `slug`, the top-level OSM `relation_id`, any `variant_relation_ids` the relation doesn't list itself, and the official `start` and `end`, which set the walking direction. A run warns when the stitched line starts or ends more than 1 km from them. The Coast to Coast's start was corrected to the beach at St Bees, where the OSM line begins (St Bees Promenade, [way 354097967](https://www.openstreetmap.org/way/354097967)); the spike's point was 2 km out to sea.

**Several extracts.** `extracts` lists one or more Geofabrik extracts, each with its `url`, the `source` recorded in `import_runs` and its ISO 3166-1 `country`. A run reads route relations from all of them and cuts its relations out of each one, then merges the pieces (`osmium merge`), so a route that crosses from one extract into the next is joined whole: the Tour du Mont Blanc needs `france/rhone-alpes`, `italy/nord-ovest` and `switzerland`. Regional extracts keep downloads small. A row's `countries` are those of the extracts its ways were found in. Geofabrik extracts overlap by a small buffer, so a route that runs right along a border can pick up its neighbour. The weekly workflow caches all extracts in a config together, keyed on the SHA-256 of their Geofabrik MD5 checksums (falling back to the places workflow's UK cache for UK-only runs, and skipping extract caching for `us-trails.json`).

**The USA's long trails** ([`us-trails.json`](./us-trails.json), PLAN D6, [`docs/research/d6-spike-findings.md`](../../docs/research/d6-spike-findings.md)) are the Pacific Crest, Appalachian and Continental Divide Trails and the John Muir Trail, from 22 state extracts (6.3 GB, all country `us`), with 94 Copernicus tiles (3.9 GB). The workflow frees runner disk for them and doesn't cache their extracts. They use `part_names` (the AT's state sections, the CDT's alternates), `official_distance_m` (the PCT and AT have no OSM distance tag) and `thru_hike_time_factor` (the AT), below.

**The routes abroad** ([`international-routes.json`](./international-routes.json), PLAN D5) are the Caminos to Santiago and the Tour du Mont Blanc, from 12 regional extracts (2.9 GB). Where OSM's relation doesn't match the official walk, a configured route can say:

- `"cut_at_ends": true`: the relation runs on past the official ends, so its line is cut at the points nearest `start` and `end`. The Camino del Norte's relation starts in Bayonne, 42 km before Irún, and the central Camino Portugués's 115 km south of Porto.
- `"display_name"`: a common English name the app shows instead of OSM's ("Camino Francés" for OSM's Galician "Camiño Francés"). Without one a route shows OSM's `name:en`, else its `name`. OSM's `name`, when different, is kept as `local_name`: a subtitle on the route page, and searched.
- `"continues_along": "<slug>"`: the route ends where it joins another configured route, and walkers carry on along it to its end. The Norte and the Primitivo join the Camino Francés at Arzúa and Melide and continue to Santiago. The route's line, distance and profile include the stretch; its stages don't. With `cut_at_ends`, stages and variants that pass within 500 m of an end are cut there too (the Norte's first stage starts at Irún, like the route).
- A loop (one piece whose ends meet) always starts at its configured `start`, as the Tour du Mont Blanc does at Les Houches.
- `"stages_in_member_order": true`: the route is walked stage by stage in the order its relation lists them, each stage stitched from where the last one ended and numbered in that order, instead of joining the nearest pieces. The GM Ringway's first and last stages both run between Manchester city centre and Sale and Stretford, so nearest-piece joining went round the ring the wrong way.
- `"part_names": {"<relation id>": "<name>"}`: names to show for the route's stages and variants where OSM's don't say which part they are: the CDT's alternates are named from map codes ("CDT jn-GR Gila River Route" shows as "Gila River Route"), and the Appalachian Trail's state sections are all named "Appalachian Trail". OSM's name is kept as the part's `local_name`, unless it only repeats its route's. Without one, a stage or variant shows its OSM name.
- `"thru_hike_time_factor": 1.25`: how much longer than Tobler's time the route takes a thru-hiker, for the app's thru-hike estimate of routes too long to walk in one go. The Appalachian Trail's rocks and roots slow walkers in a way a slope-only function can't see. It goes into the profiles of the route, its stages and variants (`thru_hike_time_factor`) and from them into the overview (`thruHikeTimeFactor`). Without one, 1.
- `"official_distance_m": 4264762`: the trail organisation's published length, shown beside our measured distance, for a route whose relation has no `distance` tag (PCTA's 2,650 mi, the ATC's 2,197.9 mi). It wins over a `distance` tag.

A configured route is read whatever its `route` tag: the run's relations are otherwise only `route=hiking` and `route=foot`. The GM Ringway's superroute ([16846803](https://www.openstreetmap.org/relation/16846803)) is tagged `route=walking`, so its 20 stages, which are `route=foot`, used to be 20 main routes; configured, they're its stages. Discovery still skips other `route=walking` relations; in the UK extract on 2026-12-30 the GM Ringway was the only one on an `iwn`, `nwn` or `rwn` network.
- `exclude` also leaves a relation out of its route's stages and variants: the Francés and Inglés "alternatives" relations each bundle many unconnected alternatives.

These live in `line_ends.py`. An unnamed stage or variant is named after its route and its `from` and `to` tags ("Camino del Norte: Ontón – Miono"), or else its relation ID.

## How climb is worked out

Heights come from Copernicus GLO-30, each tile read at its native resolution, sampled bilinearly every 25 m along the full-resolution line. The profile is stored **unsmoothed**. Holes in the height data are interpolated along the profile, never filled from OSM `ele` tags.

Climb uses a **3 m hysteresis threshold**: keep a reference height, and count a rise or fall only once the height has moved 3 m from it, then move the reference to that height. Small wobbles in the DEM never add up, while real highs and lows are kept. Against LDWA's figures for all 9 pilot routes this gives a 3.9% mean and 1.5% median error ([`docs/research/phase-0-spike-findings.md`](../../docs/research/phase-0-spike-findings.md) §3). Climb is summed piece by piece, so jumps across gaps and ferries never count. The app uses the same rule on stretches of the stored profile, so stage totals add up to the route's.

## Layout

| Module | What it does |
|---|---|
| `cli.py`, `importer.py` | The `routes-import` command and the run from config to files. |
| `config.py` | Reads the run config. |
| `discovery.py` | Plans the run: routes, their stages and variants, exclusions. |
| `quality.py` | The data quality report. |
| `http_fetch.py` | Small fetches (published checksums, whether a Copernicus tile exists) with curl, retried 3 times with backoff: urllib's IPv6-first connections sometimes fail on GitHub's runners. |
| `download.py`, `extract.py` | Cached, md5-checked downloads; the route relations in each extract, and the run's relations cut from each (`osmium getid`) and merged. |
| `osm_model.py` | Reads ways (with node locations) and relations from an OSM file. |
| `stitching.py` | Joins ways into walkable pieces in walking order, with holes and ferries as typed gaps. |
| `line_ends.py` | A configured route's line cut at its official ends, a loop started at its start, a route continued along another. |
| `route_family.py` | A route with its stages and variants, oriented and ordered along it. |
| `route_grouping.py`, `line_overlap.py`, `route_grouping_report.py` | Routes whose names extend a main route's name, grouped under it as stages or alternatives, or merged into the stage they duplicate; how lines lie against each other; the report. |
| `geo.py` | Geodesic distances, and a UTM projection for working in metres. |
| `dem.py`, `elevation.py` | Copernicus tiles (only those the lines pass through, not their bounding boxes) and height lookup; the 25 m profile and the 3 m climb rule. |
| `route_rows.py`, `slugs.py`, `r2_objects.py` | The `core.routes` row, its slug (accents folded, and en dashes, em dashes and other non-ASCII dashes made hyphens, so "A–B" is `a-b`), and its R2 objects. |
| `d1_diff.py`, `d1_import.py`, `d1_sql.py` | The changes against the live rows (ordered, budgeted units), the SQL file that applies them, SQL literals. |
| `publish.py` | Reads the live data, uploads changed objects and loads the changes with Wrangler. |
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
