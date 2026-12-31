# Build Plan

How we get from an empty repo to a working hiking planner at `hiking.questionablefocus.com`, in small steps that each ship something usable.

- **Part 1**: the direction we're taking (data sources, data model, architecture)
- **Part 2**: the roadmap
- **Part 3**: open questions. Answer inline under each one.
- **Decisions log** at the bottom

---

## Part 1: Direction

### 1.1 Guiding principles

- **Global in design, UK first in data.** Nothing in the data model or pipelines is UK-specific. The UK is just the first country we import.
- **Named, official routes only.** No drawing custom routes and no routing engine. Routes come from authoritative sources.
- **Independent datasets.** Routes, places to stay and other points of interest are separate datasets. Each has its own source, import job, schedule and tables, with no foreign keys between them. They're combined at query time or in the UI ("places to stay within 2 km of this route").
- **Don't precompute cross-dataset data yet.** Compute relationships when they're requested. Once the features and UX settle, we'll precompute or cache whatever turns out to be slow.
- **Reliable sources first.** The early work is getting trustworthy, well-attributed data flowing. Features on top (multi-day plans, route books) can iterate quickly once the data is solid.
- **Two tracks in parallel.** After the skeleton is live, the data pipelines and the frontend move forward at the same time.
- **Mobile-first.** Fully responsive from the first screen. Online by default, with the option to save a planned trip for offline use.

### 1.2 Audience

The general public: occasional and day hikers, and experienced long-distance hikers. That means:
- Route pages are server-rendered, so they show up on search engines and give good link previews.
- Clear presentation for beginners (estimated walking time, plain-English difficulty) and detail for experienced users (`sac_scale`, surface, GPX).
- We'll need abuse protection on anything that writes data (rate limiting, Turnstile).
- **We stay on Cloudflare's Workers Free plan** (see 1.14). New routes can reach production gradually over several days.

### 1.3 Routes: OpenStreetMap

Source: OSM hiking route relations (`type=route` + `route=hiking`/`route=foot`), extracted from [Geofabrik](https://download.geofabrik.de/) country extracts. The UK comes from `europe/united-kingdom-latest.osm.pbf`, which covers Great Britain and Northern Ireland (~2.3 GB).

Useful tags: `name`, `ref`, `network` (`nwn` for national, `rwn` for regional, `lwn` for local), `operator`, `website`, `distance`, `roundtrip`, `osmc:symbol` (waymark), and per-way `sac_scale`, `surface`, `trail_visibility`.

**Pilot set.** We start with a hand-picked list of OSM relation IDs in a config file rather than "every route in the UK". The list covers a range of edge cases:

| Route | Approx. length | What it tests |
|---|---|---|
| West Highland Way | 154 km | Well-mapped classic. Our baseline. |
| Pennine Way | 431 km | Long, upland, lots of climbing |
| South West Coast Path | 1,014 km | Very large relation, likely split into stage sub-relations. Stress test. |
| Offa's Dyke Path | 285 km | Crosses the England–Wales border |
| Hadrian's Wall Path | 135 km | Short, popular, easy to check against published figures |
| Cotswold Way | 164 km | Lowland and village-heavy, so lots of B&Bs and pubs |
| South Downs Way | 160 km | **Ground truth.** You've walked it and know the places to stay along it, so it's our main check that the places data is good enough. |
| Great Glen Way | 125 km | Scotland, where wild camping is allowed |
| Coast to Coast (Wainwright's) | ~300 km | Being upgraded to a National Trail. Tests how messy or variant tagging is handled. |

Expansion after the pilot: all `nwn` + `rwn` routes in the UK, then other countries' major named multi-day routes. **No `lwn` local routes** (decision 2026-12-30): the focus is major named multi-day routes.

**UK cross-check sources** (for checking our geometry and distances, not as main data). Details are in [docs/data-sources.md](docs/data-sources.md).
- England: Natural England "National Trails (England)", under the Open Government Licence (OGL). Covers 14 trails, including Offa's Dyke and the Coast to Coast.
- Wales: Natural Resources Wales "National Trails" (OGL, 3 trails).
- Scotland: no open geometry dataset, so we compare against published distances only.
- Not the nationaltrail.co.uk GPX files: their terms allow non-commercial use only and forbid data mining.

**Joining a route into a line** (proven in the spike; full details in [docs/research/phase-0-spike-findings.md](docs/research/phase-0-spike-findings.md) §2 and §7):
1. Collect the main-line ways, including through stage sub-relations. Anything with another role is a variant.
2. Build the line two ways and keep whichever has fewer gaps:
   - **graph:** split ways where they share a node, and take the longest path through each connected piece
   - **member order:** follow the relation's member list, which keeps loops
3. Order the pieces from the official start.
4. Cut ferries out as typed gaps.
5. Measure distance on the full-resolution line.

Results on the pilot: 7 of 9 routes join into a single line, and walking distance is within 2.3% of the official figure for 8 of 9. Across all 5,594 UK hiking relations, 85% join with no gaps.

**Options and variants** (e.g. the Great Glen Way's high and low routes) become their own rows with `kind=variant`, pointing at the main route. The main route follows the OSM main line by default.

### 1.4 Elevation

Elevation is a property of the route itself, not a link between datasets, so we calculate it at import time:
- **Height data: Copernicus GLO-30**, with each tile used at its native resolution. OS Terrain 50 was tested in the spike and dropped: it was no more accurate, and it over-counts on cliff-top paths.
- Resample the full-resolution route line every 25 m and sample heights. Store the profile **unsmoothed**.
- **Climb rule: a 3 m hysteresis threshold.** Climb only counts once the height has moved 3 m from the last high or low point. Against LDWA's figures for all 9 pilot routes, this gives a 3.9% mean and 1.5% median error. The app uses the same rule to work out stage totals from the stored profile.
- Fill any holes in the height data by interpolating along the profile, never from OSM `ele` tags.

### 1.5 Places to stay and other points of interest

A separate dataset from routes. Main source: OSM, imported from the same country extracts by its own job. All of these categories are included, and filtering comes later.

| Category | OSM tags |
|---|---|
| Campsite | `tourism=camp_site` (not `camp_pitch`: individual pitches are 54% of UK "campsite" objects) |
| Bothy or unstaffed hut | `tourism=wilderness_hut`, `amenity=shelter` + `shelter_type=basic_hut` |
| Staffed hut | `tourism=alpine_hut` (rare in the UK, matters globally) |
| Hostel | `tourism=hostel` |
| B&B or guest house | `tourism=guest_house` |
| Hotel | `tourism=hotel` |
| Water | `amenity=drinking_water`, `natural=spring` |
| Resupply | `shop=convenience\|supermarket` |
| Food and drink | `amenity=pub\|cafe` |
| Transport | railway stations. Bus stops (292k in the UK, 64% of all rows) are left out until a transport feature needs them. |

Bothies come from OSM `tourism=wilderness_hut` only. The Mountain Bothies Association publishes no open dataset or reuse terms. Wild-camping guidance is deferred (see the decisions log).

Booking and live availability are out of scope. We link to each place's own website (from the OSM `website`, `contact:website` and `url` tags). Only 35% of UK places to stay have one, so the UI needs a state for places with no website (e.g. a link to the place on OSM, or a web search).

Places drawn as areas (60% of places to stay) are stored at their centroid. Obvious duplicates (same category and name within ~300 m) are merged.

### 1.6 Architecture on Cloudflare

```
                        hiking.questionablefocus.com
                                     │
                 ┌───────────────────▼────────────────────┐
                 │ Worker: React Router v8 (SSR + API)    │
                 │ static assets, /api/* resource routes, │
                 │ /admin (behind Cloudflare Access)      │
                 └───┬───────────────┬──────────┬─────────┘
                     │               │          │
       ┌─────────────▼───┐ ┌─────────▼──────┐ ┌─▼──┐ ┌─────────────────┐
       │ D1: core        │ │ D1: places-gb  │ │ KV │ │       R2        │
       │ routes (global) │ │ D1: places-ie  │ │    │ │ route geometry  │
       │ plans           │ │ D1: places-…   │ │    │ │ elev. profiles  │
       │ route books     │ │ (one per       │ │    │ │ map tiles       │
       └────────▲────────┘ │  country)      │ └────┘ └────────▲────────┘
                │          └───────▲────────┘                 │
                │                  │                          │
     ┌──────────┴─────────┐  ┌─────┴──────────────┐           │
     │ Route import job   │  │ Places import job  │           │
     │ PBF → join →       │  │ per country:       │           │
     │ measure → elevation├──┼────────────────────┼───────────┘
     │ → core D1 + R2     │  │ PBF → POIs → D1    │
     └────────────────────┘  └────────────────────┘
        (independent jobs, own schedules, GitHub Actions)
```

| Layer | Choice | Notes |
|---|---|---|
| Frontend and API | **React Router v8 (framework mode) on Workers**, built with `@cloudflare/vite-plugin` | Server-rendered route pages. API endpoints are resource routes in the same Worker. Tailwind for styling. |
| Map | **MapLibre GL JS** | Basemap: a free hosted one (OpenFreeMap or Protomaps) to start. We move to a self-hosted Protomaps basemap (PMTiles on R2) before offline mode, because offline needs map tiles we're allowed to download in bulk. |
| Relational data | **D1**, split as in 1.7 | Full-text search (FTS5) for route names. |
| Large blobs | **R2** | Route geometry and elevation profiles, one object per route. Map tiles later. |
| Cache and share links | **KV** + Cache API | |
| Import jobs | **Python 3.13 + uv on GitHub Actions, on a schedule** | One package per dataset: `pipelines/routes` and `pipelines/places`. They use osmium-tool, pyosmium, shapely, pyproj, rasterio and numpy, and write to D1 (generated SQL via `wrangler d1 execute --file`) and R2. Each UK job takes about 5–15 minutes on a standard runner. Workers can't process PBF files (128 MB memory limit). Moving to Cloudflare Containers + Workflows is an option later. |
| Admin | **Cloudflare Access** in front of `/admin` | Protects the route-books admin without building accounts. Free for up to 50 users. The Worker must validate the Access JWT itself, because `ctx.access` isn't passed to Workers that serve static assets. |

**Places near a route (A3):** the Worker splits the route into chunks of about 5–10 km and queries each chunk's box, widened by the search radius, against the `(category, lat, lon)` index in each country's places database. It then works out the exact distance from the route and the km position along it, and caches the result in KV. PostGIS through Hyperdrive is the fallback if this proves too slow.

### 1.7 Data storage: per country, with a global core

The data is split by dataset size:

- **Places: one D1 database per country** (`places-gb`, `places-ie`, …). This is the big dataset: worldwide shops, bus stops and accommodation run to many millions of rows. Geofabrik extracts are already per country, so each country is a natural unit to import, and each database stays well below D1's 10 GB limit. Each country gets a Worker binding as it launches.
- **Routes: one global `core` database.** Route rows are small (the geometry lives in R2), so it'll be a long time before it gets near the limit. A global table makes three things simple that would otherwise mean querying many databases:
  - cross-border routes (E-paths, GR5, Via Alpina)
  - name search across all routes
  - route books that span countries

  Each route lists the countries it passes through, so a places lookup knows which country databases to query.
- `core` also holds plans and route books, and user accounts later.

Country codes are ISO 3166-1 alpha-2. The UK is `gb`.

Extracts overlap slightly at borders, so the places import cuts each extract to the country boundary to avoid duplicates.

Updated after the spike:

```
core.routes
  id              "osm:relation:12345"   (source-prefixed)
  slug            unique, used in public URLs ("west-highland-way")
  kind            route | stage | variant
  parent_id       the main route, for stages and variants
  source, source_ref, countries ["gb"]
  name, ref, network, operator, website, waymark
  distance_m            walking distance (excludes ferries and gaps)
  distance_official_m   parsed from the OSM distance tag
  ferry_m, piece_count, max_gap_m        (data quality)
  ascent_m, descent_m, min_ele_m, max_ele_m
  roundtrip
  sac_scale_share, surface_share   JSON: % of length per value
  min_lon, min_lat, max_lon, max_lat     (indexed)
  geometry_key, profile_key   → R2: routes/osm-relation-<id>/geometry.geojson, …/profile.json
  imported_at, source_updated_at

core.route_aliases   (old_id → new_id, so old links still work when OSM IDs change)

places-<cc>.places
  id              "osm:node:678" | "osm:way:910" | "osm:relation:…"
  source, source_ref
  category        (campsite | bothy | hut | hostel | guesthouse | hotel |
                   water | shop | pub | cafe | station | …)
  name, lat, lon  (centroid for areas)
  website
  attributes      JSON (fee, capacity, opening_hours, phone, …)
  imported_at, source_updated_at
```

Sizes measured in the spike: every UK route takes 2.6 MB in `core`. `places-gb` with every category is 98 MB, or about 37 MB without bus stops. All UK route geometry is 13 MB (simplified to 10 m) plus 42 MB of profiles in R2.

**IDs aren't fully stable.** OSM relation IDs change when mappers rebuild a route, and stage relations get reorganised. A place's ID changes if a point is redrawn as an area. So public URLs use `slug`, `route_aliases` keeps old links working, and plans store a **snapshot** (name, category, position) alongside each place ID.

No foreign keys between routes and places. Plans and route books hold route and place IDs.

### 1.8 Walking time

Tobler's hiking function, applied segment by segment along the elevation profile. Multi-day routes show **recommended days**: total walking hours divided by a daily walking budget of about 5.5 h, calibrated so the South Downs Way comes out at 7 days. Day routes show walking time instead. The A4 planner will let people choose their own number of days.

### 1.9 Design (basic, to iterate on)

No branding yet, so a clean outdoor look:
- **Layout:** map-first.
  - Mobile: a full-screen map with a draggable bottom sheet for search results, route details and the itinerary.
  - Desktop: a side panel next to the map.
- **Style:** Tailwind with a neutral palette and a deep green accent, system fonts, high contrast so it's readable outdoors in sunlight, and large tap targets.
- **Units:** switchable between km/m and miles/ft. Defaults to km, with miles shown alongside.
- **Route page:** stats strip (distance, ascent, time, difficulty) → map → elevation profile → stages → places to stay.

### 1.10 Environments and deploys

- **Production only.** Merging to `main` deploys straight to production.
- **Per-PR previews:** a preview deploy for each PR, isolated from production data.
- Plain Worker version preview URLs (`--preview-alias`) share *production's* bindings, so we don't use them for PRs.
- Instead, **Workers Previews** (`wrangler preview`, Wrangler 4.135 or later) gives previews their own bindings through a `previews` block in the wrangler config. These point at shared `hiking-preview-*` D1, R2 and KV resources seeded with pilot data. A separate `hiking-preview` Worker is the fallback if Workers Previews doesn't work out in CI.
- Database migrations run against the preview databases on the PR, and against production on merge.

### 1.11 Testing

Outside-in and behaviour-focused:
- **API and page behaviour tests** run against the real Worker (`@cloudflare/vitest-plugin`) with seeded local D1 and R2. Example: "the West Highland Way page shows 154 km and about 3,800 m of ascent".
- **End-to-end tests** (Playwright, mobile and desktop viewports) for key journeys: search, view a route, see places to stay, plan stages, export GPX, save offline.
- **Import tests** against small checked-in OSM fixtures, checking the outputs: the joined line is continuous, the distance is within tolerance of the official figure, and variants are handled.

### 1.12 Licences and attribution

Full research is in [docs/data-sources.md](docs/data-sources.md), including ready-to-use attribution snippets. Our obligations:
- **"© OpenStreetMap" on every map**, linked to the copyright page. It must be visible without the user interacting, and it applies offline too. Attach it to our own route and places layers as well as the basemap. The map's attribution also links to `/data` ("Sources and licences"). Map pages carry no other credit.
- **One short footer line on pages without a map:** "© OpenStreetMap · Elevation: Copernicus · Sources and licences". The full Copernicus "produced using…" notice and its liability sentence live on `/data`, not next to each figure. (Consolidated at the user's request, 2026-12-30.)
- **A `/data` licences page**, linked from the footer, with every source's full notice. It also states that our routes and places data is an ODbL *derivative database*, and offers a copy of that data on request (ODbL 4.6). The repo stays private, so requests go to **hiking@questionablefocus.com**.
- **Licence notices inside every GPX file**, which we treat as ODbL database extracts.
- **Don't mix sources** within a property. For example, never fill elevation gaps from OSM `ele` tags.

### 1.14 Staying within the free plan

**Stay on the free plan for as long as possible.** Don't buy our way out of a limit; design around it first.

Limits are account-wide, so production and preview share them:

| Service | Free limit |
|---|---|
| D1 | 100k rows written a day (index and FTS updates count too), 5M rows read a day, 5 GB storage |
| Workers | 100k requests a day, 10 ms CPU per request (static assets are free) |
| KV | 1k writes a day |
| R2 | 10 GB storage, 10M reads a month |

How we design for them:
- **Imports only write what changed.** Each job reads the live rows, compares them with the new build, and writes only inserts, updates and deletes.
  - Each run has a **write budget**: about 40k rows for places and 20k for routes.
  - A run that hits its budget records status `partial`, and the next run carries on.
  - New datasets, such as all UK routes, roll out over several days.
- **Preview data isn't reloaded on a schedule**, only on demand.
- **Caches use the Cache API, not KV.**
- **Watch CPU time** on heavy endpoints (10 ms per request).
- **Watch D1 reads too** (5M rows a day). On 2026-12-28, places along a route read about 85k rows per query, because the `(category, lat, lon)` index only narrows by latitude. That's about 45.7M rows from 538 queries. The fixes:
  1. load places only on demand, by category (A3.1)
  2. look up only the windows around each night's stop in the planner (A4.2)
  3. if reads are still too high: a grid-square lookup (e.g. places split into ~10 km grid-square files in R2, written by the places import)
- **Never load-test against production.** Measure locally, or on preview.
- **Map tiles are read by the browser directly from a public R2 bucket** on its own custom domain, so loading tiles never invokes the Worker. Only one copy of the ~3.2 GB tile archive is kept.

### 1.13 Cycling suitability (bonus, later)

Derived from the per-way OSM tags along a route (`bicycle`, `mtb:scale`, `surface`, `smoothness`, `highway`) and shown as a breakdown, e.g. "60% gravel-bike friendly". It's intrinsic route data, so it gets calculated by the route import job.

---

## Part 2: Roadmap

After Phase 1, the **Data** and **App** tracks run in parallel. App work uses whatever data the data track has produced so far, starting with seeded fixtures.

### Phase 0: Data spike ✅ *(done, PRs #12–#20; spike code retired)*
Results are in [docs/research/phase-0-spike-findings.md](docs/research/phase-0-spike-findings.md), and the approach in 1.3–1.7 has been updated to match.
- [x] OSM relation IDs for the 9 pilot routes (now in [pipelines/routes/pilot-routes.json](pipelines/routes/pilot-routes.json)).
- [x] Pilot relations and places pulled from the UK extract.
- [x] Routes joined into lines. 7 of 9 come out as a single line. Distances are within 2.3% of the official figures for 8 of 9.
- [x] Elevation: Copernicus GLO-30 with a 3 m climb threshold chosen (3.9% mean error against LDWA).
- [x] Places counted along each route, and a South Downs Way list checked (spike code retired).
- [x] Licences checked. See [docs/data-sources.md](docs/data-sources.md).
- [x] Seed data for the app (now [fixtures/seed/routes/](fixtures/seed/routes/)).

### Phase 1: Skeleton and deploy ✅ *(done, PRs #5–#11)*
**Goal:** a mobile-friendly map live at `hiking.questionablefocus.com`.
- [x] GitHub repo: `questionablefocus/hiking` (private).
- [x] React Router v8 (the successor to v7's framework mode) + Cloudflare Vite plugin v1, TypeScript, pnpm, Tailwind, oxlint and oxfmt.
- [x] Basic layout (1.9): full-screen MapLibre map, bottom sheet on mobile and side panel on desktop, OpenFreeMap basemap, attribution, units toggle.
- [x] D1 `core` and `places-gb` (with migrations), R2 and KV bindings, plus `hiking-preview-*` copies for previews.
- [x] Test harness: `@cloudflare/vitest-plugin` and Playwright (mobile and desktop).
- [x] GitHub Actions: lint, typecheck, tests and end-to-end on every PR. Production deploy on merge to `main`, with a health check. Workers Previews per PR (1.10). Ruff and pytest for `data-spike/` (since retired).
- [x] Dependabot (npm, GitHub Actions, uv), with alerts and security updates switched on.
- [x] Custom domain.
- [x] README "Development" section.

**Follow-ups in progress:** attribution visible in every mobile sheet position, the `/data` licences page, and branch protection on `main`.

### Data track
**D1. Route import v1 (pilot)** ✅ *(PRs #27, #28, #37, #40, #44, #45)*
- [x] `pipelines/routes` (Python): pilot config → UK extract → join → measure → elevation → `core.routes` + R2 objects. Stages and variants are rows of their own.
- [x] Idempotent: staging table then swap, aliases recorded, `import_runs` provenance.
- [x] Weekly GitHub Action (Mondays 05:17 UTC) plus manual runs. Preview is seeded from the same job.
- [x] Fixture-based tests. The real pilot output is committed as seed data in `fixtures/seed/routes/`.
- [ ] Follow-ups: slug-level aliases, checking the Coast to Coast start point.

**D2. Places import v1 (UK)** ✅ *(PRs #25, #31, #41, #43)*
- [x] `pipelines/places` (Python): UK extract → clip to the UK boundary → categorise → centroids → dedupe → `places-gb` (157,977 places).
- [x] Weekly GitHub Action (Mondays 04:17 UTC), with a guard that refuses to replace the data with a much smaller set.
- [x] Fixture-based tests (45).

**D3. All UK national and regional routes** ✅ *(live with A1.1: 501 main routes)*
- [x] Switch from the pilot ID list to all `nwn` + `rwn` hiking relations in the UK, keeping an override list for exclusions and fixes.
- [x] A data quality report per import (routes that failed to join, large distance mismatches), on each run's summary page.

~~**D4. UK local routes**~~ *Removed (2026-12-30): no `lwn` local routes; the focus is major named multi-day routes.*

**D3.1 Route families** ✅ *(PRs #107, #109, #111, #112, #114)*
In OSM, sections, links and alternatives are often separate relations, not members of the main route. Production has 46 of them across 14 main routes, e.g. Capital Ring (Section 01–15), "1066 Country Walk - Hastings Link", "Thames Path - northern bank".
- [x] The routes import groups a relation under a main route when its name extends the main route's name **and** its line touches the main route.
  - Lying along the main route → **stage**, ordered along it.
  - Otherwise → **alternative or link** (`variant`).
  - An overrides list handles exceptions, and each run produces a report.
- [x] The main list shows main routes only. The route page lists stages and **"Alternatives and links"**. Child pages say "Part of [main route]". IDs and slugs stay unchanged.
- [ ] The London LOOP's 24 sections are separate main routes, not stages of the London Outer Orbital Path. Their names don't extend the main route's name, so they need a name rule or overrides.

**D5. First routes outside the UK: the Caminos to Santiago and the Tour du Mont Blanc** ✅ *(routes live; places loading until ~2027-01-08. PRs #104, #106, #110, #113, #117)*
The first test of the global design:
- routes that cross borders (`countries` lists them all)
- one places database per country
- Alpine huts (`tourism=alpine_hut`) and Camino albergues (pilgrim hostels)

Routes, defaults that can be amended (Q34):
- Camino Francés (Saint-Jean-Pied-de-Port → Santiago, ~780 km)
- Camino Portugués, central from Porto and the coastal variant
- Camino del Norte (~820 km)
- Camino Primitivo (~320 km)
- Camino Inglés (~120 km)
- Finisterre–Muxía as an extension
- Tour du Mont Blanc (~170 km, France, Italy and Switzerland), with its main official variants

Countries touched: ES, PT and FR for the Caminos; FR, IT and CH for the TMB.

Steps:
- [x] **Spike** done: [docs/research/d5-spike-findings.md](docs/research/d5-spike-findings.md) (PRs #100, #102). Six of the eight routes join within 0–2% of published distances. Local only, no production writes:
  - OSM relation IDs and structure
  - joining quality, and distance against official figures
  - which Geofabrik extracts are needed (regional extracts where possible, to keep runner disk and time down)
  - how albergues and refuges are tagged in OSM, and how many there are along each route
  - places volume per country
  - what in the pipelines and app is still UK-specific
- [x] Routes added to `core` through the routes import, within the daily write budget. Before that, these import changes are needed:
  - scope the diff to the run's countries, so an international run can't delete UK routes
  - cut routes at their configured ends
  - start loops at their configured start (the TMB)
  - drop "all alternatives in one relation" variant bags
  - name the Norte's variants from their `from`/`to` tags
  - a "continue along another route" override, so the **Norte and Primitivo continue to Santiago** along the Francés
  - cache the multiple extracts in the workflow
- [ ] **Coastal Portugués skipped for now.** It's badly mapped in OSM: a mis-tagged relation and a 23.5 km hole. Add it once OSM is fixed.
- [x] **Places import:** skip the boundary clip, with a warning, when a country's boundary is incomplete (Spain, France).
- [x] **One shared places database** (decision 2026-12-29, replacing a database per country). D1's free plan allows 10 databases and the account already has 8.
  - Add a `country` column to the existing places database (`hiking-places-gb`; the name is now historical). Every country maps to that one binding.
  - Scope each import's diff to its own countries.
  - Everything comes to ~191 MB against D1's 500 MB per-database limit. Split by region when it outgrows that.
  - **Free plan:** new countries start with **places to stay plus water only** (Q35). The shops, cafés and pubs categories are most of the rows and can follow later.
  - First loads are spread over days by the write budget.
  - The total D1 storage limit (5 GB) is watched.
- [x] App checks:
  - names with accents and their slugs
  - the planner on a 780 km route
  - labels: "Hostels and albergues" (albergues are plain `tourism=hostel` in OSM), and the bothy category renamed for outside the UK
  - huts for the TMB refuges

**D6. The USA's long trails** ✅ *(live 2026-12-30; follow-ups PRs #180–#183)*
The user's choice for the next country: the big US long-distance trails, starting with the **Pacific Crest Trail**. Default set (amendable, Q37): the Triple Crown — **Pacific Crest Trail** (~4,270 km), **Appalachian Trail** (~3,520 km), **Continental Divide Trail** (~5,000 km) — plus the **John Muir Trail** as a PCT-linked route if it joins cleanly.
- [x] **Spike** *(PR #149, [docs/research/d6-spike-findings.md](docs/research/d6-spike-findings.md))*: all four trails join into one line with no gaps (PCT −1.3%, CDT −0.8%, JMT −0.9%, AT −4.0% against official figures). A 5 km places corridor is about 4.7k rows; the first load is about 22k rows over 2–3 days.
- [x] **Built and live** *(PRs #153, #155, #156, #158–#160, #162, #163, #166, #168, #171, #176–#178)*:
  - routes: the PCT (4,210 km, about 5 months), the AT (3,395 km, about 5½ months, pace factor 1.25), the CDT (4,833 km, 16 named alternates as variants) and the JMT as its own route. The Columbus Route is left out (83 km gap). Weekly import on Wednesdays.
  - places: a 5 km corridor for places to stay, Shelters and water, and 20 km for shops and post offices (9,260 places). The corridor is only an import filter; places store no route IDs. A partial index keeps US lookups off the European rows (a whole-PCT water lookup reads 1,372 rows, not 12k+).
  - long rows are also written as 50 km sections, so a lookup near a night reads only 1–2 of them (under 1 ms CPU)
  - km stays the default unit everywhere
- [x] All 9,260 US places loaded over two days (37,047 rows written), the second day's 4,261 by a manual run within the daily budget.
- [x] Long routes (over 1,000 km): the route page looks places up a stage or a 50 km stretch at a time, and a whole-route lookup is refused. Switching a place type on the PCT costs 10–16 ms CPU, not 90–220 ms. *(PR #180)*
- [x] Resupply: shops and post offices are looked up 20 km from every route, nearest first, with their distance off it. A US lookup reads about 38 rows. *(PR #181)*
- [x] Slugs: en and em dashes become hyphens ("A–B" → "a-b"). No live slug changed, and all 23 routes in the three books resolve. *(PR #182)*
- [x] Planner: offers Shelters and Post offices on US routes. *(PR #183; no automated test yet, as the e2e seed has no US route)*
- [x] Places endpoint CPU profile: the production profiler found no recent executions, and a local profile showed about 9 ms per lookup spread over routing, D1 calls and Response handling. Nothing cheap to fix, so parked like A1.1.
- [ ] Scheduled imports: no scheduled run has fired yet. The only one due so far was the places job at 04:17 UTC on 2026-12-31, and every import has been run by hand. Check the 2027-01-01 places run and the 2027-01-04 routes run; if they don't fire, fix the schedules before relying on the weekly imports.
- Later: other US National Scenic Trails, Ireland and others as needed. All routes go into `core`, all places into the shared places database.

### App track
**A1.1 Browsing at UK scale** ✅ *(PRs #99, #101, #108, #116, #119, #122)*
- [x] The routes import writes two static overview files to R2: route summaries, and every main route line simplified to 50 m.
- [x] The home page browses from them: about 3 Worker requests per visit, and **no D1 reads or Worker requests per map move or filter change**.
- [x] National routes are drawn bold, with regional ones fading in. There's a national/regional filter, an honest count and "Show 50 more".
- [x] Walking times come from the import. Search also matches stage, section and link names (`partNames`).
- [x] Server-rendering CPU *(PRs #125, #126, #127)*: pages are cached at the edge (0–2 ms CPU on a hit), the warm path is trimmed and the Worker bundle went from ~1,062 KB to ~786 KB. Uncached renders on cold isolates still take about 20–110 ms, mostly module parsing, JIT and GC; every request has returned ok.
- [ ] *(Parked)* If Workers start returning CPU-limit errors (1102), pre-render the main pages to R2 at the end of the routes import and serve them on a cache miss.

**A1. Browse and search** ✅ *(PRs #29, #32, #35)*
- [x] Map shows the main routes in view.
- [x] Route name search (FTS) across everywhere. Without a search, the list follows the map view.
- [x] Route list with distance, ascent and walking time.
- [x] Filters: distance, ascent, loop or linear. Difficulty filter waits for better `sac_scale` coverage.

**A2. Route page** ✅ *(PRs #26, #39, #46, #47, #49)*
- [x] Stats (with the official distance when it differs), operator and website links.
- [x] Elevation profile chart linked to the map in both directions, with touch and keyboard support.
- [x] Walking time (Tobler's function) with relaxed, average and fast paces.
- [x] Stages and variants.
- [x] GPX download with licence metadata.
- [x] Attribution (1.12) and data freshness from `import_runs`.
- [x] `/data` licences page (PR #22).
- [x] Meta and Open Graph tags. A link-preview **image** is deferred.
- [ ] Follow-ups: hide the difficulty and surface breakdowns when mostly unrecorded, redirect old slugs, show the waymark (later).

**A3. Places to stay along a route** ✅ *(PRs #59, #60, #61)*
- [x] Spatial query approach decided: D1 chunked box queries (see 1.6).
- [x] `GET /api/routes/:slug/places?radius=…&categories=…`.
- [x] Map markers plus a list sorted by km along the route, with distance off the route.
- [x] Category chips, a "Useful stops" toggle, and a radius choice.

**A3.1 Places on demand** ✅ *(PRs #82, #83, #84)*
- [x] Opening a route shows **just the route**: no place pins and no places lookup.
- [x] The user switches on the types of place they want (campsites, hostels, B&Bs, …, useful stops). Only the types switched on are fetched, one category per request, and cached.
- [x] Measure D1 `rows_read` per user action (D1 returns it in each query's `meta`), and keep a budget for it in tests.
- [x] *Deferred until accounts (A9c):* remember the user's preferred place types, so they don't have to choose them again.

**A4. Multi-day planner v1** ✅ *(PRs #63, #65, #67, #71; saving and sharing in #69)*
- [x] Direction, plus start and end points.
- [x] Per-day target by distance or time, adjustable for each day, and rest days.
- [x] Planning rules, and an automatic split that ends each day at a nearby place to stay.
- [x] Manual adjustment: drag a day's end, or choose a different overnight stop.
- [x] Itinerary with day stats, stops along the way and mini profiles. Days are drawn on the map.
- [x] GPX export (one track, or one per day) and a printable view.
- [x] Save and share by link (PR #69).

**A4.2 Planning UX v2** ✅ *(PRs #86, #87, #88, #92)*
The user decides; the app shows the options.
- [x] **Inputs:** how many days, and/or how far to walk per day. Either one sets the other, and both can be adjusted for each day.
- [x] **See the segments:** each day's stretch on the map and the profile, with its distance, climb and walking time.
- [x] **Places near each night's stop:** places within a window around each day's end, by the place types the user has switched on. This is visual only: no ranking and no automatic choice. Lookups cover only these windows, not the whole route.
- [x] **Star places** to add them to the plan: any number per night, as options.
- [x] **Plan summary:** a written-up overview for organising. For each night, the day's stats and the starred options (name, type, distance off route, website, phone, OSM link). Printable and shareable.
- [x] **Data model:** a plan stays independent of the routes and places data. It **references** them by ID (route ID and slug, place IDs) and stores a small snapshot of each starred place (name, category, position), so the plan still reads correctly if the source data changes. It's versioned JSON in `core.plans`, with a schema version bump from v1.
- [x] The v1 automatic rules ("prefer campsites", "indoor every Nth night") become optional helpers, or are dropped if v2 makes them unnecessary.
- [ ] Follow-ups: type a distance for an individual day (only dragging the day's end is built so far); give unnamed places a better label than repeating their type.

**A5. Offline** *(parked: a nice-to-have)*
- [x] Self-hosted Protomaps basemap built and behind a switch (PRs #62, #64, #68). **Parked:** production stays on OpenFreeMap. The preference is to use someone else's hosted tiles rather than host our own. The monthly refresh schedule is off (PR #77). The branch that moves tiles to a public bucket (`gobbledygook88/basemap-public`) is unmerged.
- [ ] PWA: installable, with a service worker.
- [ ] "Save for offline" on a plan: stores the plan, route geometry, profile, places, and map tiles for a corridor along the route (e.g. ±3 km, up to zoom 15). Shows the download size first.
- [ ] Manage saved trips and storage. Ask the browser for persistent storage so iOS doesn't clear it.
- [ ] Works with no signal: map, itinerary, and your position on the route (GPS).

**A7. Mobile layout** ✅ *(PRs #115, #118)*
- [x] Fixed: the planner scrolled the whole page off screen on mobile, because hidden radio inputs escaped the sheet. Map pages now sit in a frame that never scrolls; the sheet is the only scroll container.
- [x] Mobile layout tests on desktop, Android (Pixel 7) and iPhone Safari (iPhone 15).
- [ ] Check keyboard behaviour on real phones; it can't be emulated.

**A6. Route books + admin** ✅ *(PRs #130–#135, #139)*
- [x] `/admin` behind Cloudflare Access: one allowed admin (the user), signing in with an emailed one-time code. The Worker checks the Access JWT itself and refuses admin requests when Access isn't configured. Admins are added or removed under Zero Trust → Access → Applications → Hiking admin.
- [x] Create, edit and order route books: title, area, intro text (plain text) and a hand-picked, ordered list of routes with a note each. Books are drafts until published, with a preview. No cover images for now.
- [x] Public route book pages (`/books/:slug`, server-rendered) and a browse page (`/books`). Books reference routes by ID and are joined at query time; a route that has gone is skipped publicly and flagged in the admin. Old book slugs redirect.
- [x] Editing a book refreshes cached pages: a trigger-maintained change counter is part of the page cache's data version.
- [x] Starter drafts seeded: England's National Trails (15 routes; the Pennine Bridleway isn't in OSM as a walking route), the Caminos to Santiago (6), London's Capital Ring and LOOP (2).
- [x] The user edits and publishes the starter books (all three published 2026-12-30).
- [x] A map on each book page showing only the book's routes, from the overview route lines, using the map-page layout (A7). Also used by the admin preview. *(PR #139)*
- [x] Attribution consolidated *(PR #141)*: maps carry "© OpenStreetMap", the basemap credit and "Sources and licences"; pages without a map get one footer line.

**A8. Follow-ups batch** *(PRs #143–#147, #150, #157, #161, #164, #167)*
- [x] Planner: type a distance for an individual day. A typed day can reach as far as the route's end allows, snaps to 100 m and says why a number is refused. *(PR #143; the field itself shipped in #97)*
- [x] Planner: unnamed places are labelled from their own tags (brand or operator, then street or town), otherwise by kind and route km, e.g. "Water point at km 45.4". No new D1 reads. *(PR #144)*
- [x] Route page: the difficulty and surface breakdowns are hidden when more than 50% is unrecorded (live since #52; README updated in #145).
- [x] Home page: list ↔ map highlighting, sharing the book page's code. *(PR #146)*
- [x] Data: the London LOOP's 24 sections are stages of the LOOP, with clean `london-loop-section-N` slugs (old slugs redirect). Three diversions and alternatives became variants. Production run: 290 rows written. *(PR #147)*
- [x] Data: Greater Manchester Ringway (321 km) is one route with 20 stages in order, configured explicitly because its parent is tagged `route=walking`. *(PR #150)*
- [x] Data: the three E2 fragments are stages of "European long distance path E2 west", the UK's E2 relation in OSM. *(PR #150)*
- [x] Browsing: main routes under 8 km are hidden from the home list, map and search (21 routes; one setting in `config/route-browsing.json`). Stages and variants are unaffected, and route pages stay reachable by link. *(PR #157)*
- [x] Planner: no fixed day limit *(PRs #161, #164, #167)*. Places are looked up only for nights in view; saved plans are sized for 200 days and no longer parse the profile on the server; long itineraries scroll smoothly on phones.
- [x] Places near a night on very long routes read only the 1–2 sections around the night (under 1 ms CPU). *(PR #171)*
- [x] CI: changes to `config/` run the app and routes checks. *(PR #170)*

**A9. Accounts** *(the shared Questionable Focus sign-in at `auth.questionablefocus.com`)*
Signing in is optional for browsing. From A10, making and editing plans needs an account.
- [x] **A9a Sign-in:** the client, `/auth/sign-in`, `/auth/callback` and `/auth/sign-out`, the header's "Sign in" and account menu ("Sign out", "Sign out of all apps"), and the page cache skipped for signed-in requests. Off on PR previews.
- [x] **A9b "My plans":** a plan saved while signed in belongs to the account (`session.accountId`), and "My plans" lists them. Share links keep working for anyone. Anonymous plans can't be claimed; a signed-in person opening someone else's plan can "Save a copy to My plans". The owner can delete a plan, after a confirmation tick.
- [x] **A9c Remembered place types** (A3.1): the place types a signed-in person switches on are remembered per account, on any device.
- [x] **Go-live:** signing in is on in production, against `https://auth.questionablefocus.com`. PR previews stay off.
  - [x] `HIKING_CLIENT_SECRET` set on both Workers, production only, as the auth repo's `docs/integrating-an-app.md` (step 2) shows; none is set on the Preview base config. *(the coordinator, 2026-12-31)*
  - [x] Production's `AUTH_ISSUER` set to `https://auth.questionablefocus.com` (previews stay empty), and `HIKING_CLIENT_SECRET` added to `secrets.required`, so `wrangler types` declares it and a deploy without it fails. `LOCAL_HIKING_CLIENT_SECRET` is gone: `.dev.vars` sets `HIKING_CLIENT_SECRET` for the fake sign-in. The deploy is a new version, so the page cache starts afresh and every signed-out page gets its "Sign in". From now on, planning needs an account (A10a). A browser may show a planner it kept from before go-live once more (route pages are kept for up to 5 minutes, then revalidated), and saving from it asks to sign in. *(PR #209)*
  - [x] Verified on production by the user (2026-12-31): signing in and out with Google and with Microsoft works on `hiking.questionablefocus.com`.
- [ ] **Production checks not yet reported:** signing in from a route page comes back to it; "My plans" lists a plan saved signed in; "Sign out of all apps" signs out at the auth service and comes back to the home page.
- [ ] **Dependabot and GitHub Packages:** run Dependabot's "Check for updates" on the npm manifest and check it reaches `@questionablefocus/auth-client` (the auth guide's Dependabot check); if not, add a `registries` entry and the `PACKAGES_READ_TOKEN` Dependabot secret. The `.npmrc` switch (PR #213) doesn't change this: Dependabot drops `.npmrc` lines containing `${...}` either way.

**A10. Plans with accounts** *(the user's brief, 2026-12-31)*
Plans become something you make signed in, keep editing at one link, and can work on with others. The sign-in rules switched on with A9's go-live; until then production kept anonymous saving, as PR previews still do.
- [x] **A10a Sign in to plan:** "Plan a trip" asks signed-out people to sign in before the planner opens, and brings them back to it. A shared plan's link still opens read-only for anyone; "Save a copy" asks them to sign in. Existing anonymous plans stay readable and can be copied, never claimed. *(PR #189)*
- [x] **A10b Edit in place:** the owner opens their plan at `/plans/:id` and edits and saves it there. The link never changes, so it can be shared once. Anyone else sees it read-only, with "Save a copy to My plans", which opens their own copy for editing. Shared links show the latest save (no stale page cache). *(PR #191)*
- [x] **A10b+ Keep unsaved work** *(the coordinator's addition, 2026-12-31)*: the planner keeps an unsaved trip per route in the browser and restores it on coming back, until it's saved to a link; "Start afresh" forgets it. *(PR #192)*
- [x] **A10c Collaborators:** the owner copies an "invite to edit" link and sends it however they like; whoever opens it signs in and joins. The owner can turn the link off or make a new one, and remove people; collaborators can leave. "My plans" lists "Shared with me" separately. Every plan page says plainly which it is: "Your plan", "Shared with you by <name>: everyone on it sees your changes", or "Your copy of <name>'s plan". Names come from the sign-in, never emails. *(PR #193)*
- [x] **A10d Live co-editing:** collaborators see each other's changes as they're made, and who else is there. A Durable Object per open plan, with WebSocket hibernation, keeps it on the free plan; D1 stays the plan's record. A spike checks the free-plan limits first. *(PR #195)*

**A11. Settings and a calmer route page** *(the user's brief, 2026-12-31)*
- [x] **A11a Settings page** (`/settings`): km or miles (moved out of the header), the place types shown along routes (A9c's remembered types; the chips leave the route page), planner defaults (distance a day, places near each night) and which route page sections show. Stored on the account when signed in, otherwise on the device, without breaking the page cache.
  - [x] The page, linked by a gear icon in the header, with km or miles moved out of the header. Signed-in settings live in `account_preferences.settings` (migration 0012) and come back with the row the root loader already reads. *(PR #188)*
  - [x] The place types shown along routes, and how far from the route; on the route page, a line saying what's on, with a link to change it, and the first 10 places with "Show all". A9c's remembered place types became this setting (one endpoint, one column; migration 0013 drops `place_categories`). *(PR #190)*
  - [x] Planner defaults: usual distance a day (5 to 60 km, or each route's recommended days), and the kinds of place near each night; a new plan starts with them, a saved plan keeps its own. *(PR #194)*
  - [x] Which route page sections show (show or hide switches), hidden before the page is drawn: from the account on a signed-in person's page, from the device by a tiny `<head>` script otherwise. *(PR #197)*
- [x] **A11b Calmer route page, mobile first:** one clear next step ("Plan a trip"), less scrolling and fewer elements, with details folded away or moved to settings. A mobile audit with before and after screenshots, agreed before building.
  - [x] Mobile audit agreed (2026-12-31): three key facts, then "Plan a trip" with a small GPX button beside it, then the elevation profile; the other stats, difficulty and surface, stages, alternatives and links, and links and data fold into closed disclosures; the place chips move to settings; on mobile the map credits become the compact credits button. Desktop too.
  - [x] The calmer layout, with before and after screenshots on mobile and desktop: three facts, "Plan a trip" with a small GPX button (a day walk's "Download GPX" alone), the elevation profile (its hint only with a mouse), and the rest in closed folds; the map's credits in one or two short lines on a phone, every credit still on the map's face. *(PR #196)*
- [ ] **A11c Follow-ups and a calmer planner** *(the user's brief, 2026-12-31)*: the planner (`/routes/:slug/plan` and the plan editor) gets the route page's declutter: one clear next step at a time, less scrolling on phones.
  - [x] Picking a stretch plans it at your usual distance a day (or in the route's recommended days for that stretch), instead of keeping the day count. Walking it the other way still keeps the days. *(PR #199)*
  - [x] The planner's save and editor buttons use the shared button styles (`app/components/button-styles.ts`), as do the plan pages, the route page and the home list: filled for the next step, outlined for others, red for what can't be undone, and links for small actions, all 44 px tall with a keyboard focus ring. *(PR #201)*
  - [x] Planner audit agreed (2026-12-31). On a phone the planner was 4,187 px long for the South Downs Way and 81,586 px for the Pacific Crest Trail, with "Save and share" last. Agreed: set the pace (days and km a day first, with stretch and direction and the places near each night folded behind what's chosen), review the days (each a short row that opens), and save or share from a bar kept at the panel's foot.
  - [x] The agreed declutter, in small PRs. On a phone, the planner went from 4,187 to 1,080 px on the South Downs Way and from 81,586 to 1,660 px on the Pacific Crest Trail, with "Save and share" always in view:
    - [x] The next step kept in view: "Save and share this plan" (planner) or the save status and "Done" (editor) in a bar at the panel's foot, part of the panel's layout so it stays put when a phone's keyboard opens. Days and km a day come first; "Stretch and direction" and "Places near each night" fold away, each saying what's chosen; the profile follows them; downloads and printing fold into "Download GPX or print". Who can see a saved plan is said on its page. *(PR #203)*
    - [x] The days as short rows ("Day 1 · 23.4 km", climb, time, starred places) that open to the day's profile, moving its end, the night's places and a rest day. Places are looked up only for opened days, so the lookups get no dearer. *(PR #204)*
    - [x] The saved plan page: "Copy link" and "Edit plan" first, with who can see it and where it's kept in one line, and "Invite people to edit" (saying who's on it), downloads and deleting or leaving folded away. *(PR #205)*
    - [x] The profile's night numbers only where they fit, on long trips: every 2nd, 5th, 10th… night, at least 24 px apart, with the bands shading that many days at a time. *(PR #206)*
    - [x] Trips over 14 days grouped into closed blocks of ten days ("Days 11 to 20 · 284.3 km · ★ 3 starred"), which open to their rows. *(PR #207)*
  - [x] Deleted the `a11-screenshots`, `a11c-screenshots` and `header-polish-screenshots` branches (2026-12-31, as asked). The screenshots in the A11, A11c and header PRs no longer show.

**A12. Header polish** *(the user's brief, 2026-12-31)*
- [x] **Sign-in return address:** a kept page's "Sign in" no longer sends people back to the address of whoever filled the cache (`?return_to=%2F%3Fcb%3D5112` on the home page). The server's HTML names the page by its path; the browser adds the visitor's own query once hydrated. *(PR #211)*
- [x] **One set of header controls:** "Sign in", the settings icon, "Route books" and the signed-in avatar in one group, with the same height (44 px), spacing, hover, rounding and keyboard focus ring (a new quiet button style in `button-styles.ts`). *(PR #212)*
- [x] **A Route books icon:** an open-book icon in the header (`RouteBooksIcon`, drawn like the settings gear), named "Route books" for screen readers and in its tooltip; the words stay beside it from 640 px wide, the icon alone on phones. *(PR #214)*

### Later
- **Places filtering:** richer filters (price, facilities, opening times).
- **A start date for a plan**, so its days read as dates (A11c audit: not asked for yet).
- **Wild-camping guidance** per area.
- **Map performance:** a route overlay as PMTiles once GeoJSON gets too heavy. Hillshade and terrain.
- **Precompute and cache** places-near-route and other slow queries, once the UX settles.
- **Cycling suitability** (1.13).
- **Analytics** (to decide then).
- **Extras:** weather per stage (Open-Meteo; a paid plan once any paid features exist), sunrise and sunset, public transport to trailheads, natural-language search (Workers AI).

---

## Part 3: Open questions

Answered questions have moved to the decisions log. Numbers are kept stable.

**Q34. Which Caminos?** The default set is in D5 (Francés, Portugués central and coastal, Norte, Primitivo, Inglés, plus Finisterre–Muxía). Add or drop any, e.g. the Vía de la Plata (~1,000 km) or the Le Puy route in France (GR 65)?
> Answer:

**Q35. Places outside the UK:** on the free plan, new countries start with places to stay plus water only, because shops, cafés and pubs are most of the rows. OK?
> Answer:

**Q37. Which US trails?** Default: the Triple Crown (PCT, AT, CDT), plus the John Muir Trail if it joins cleanly. Others later: the Arizona Trail, Colorado Trail, Pacific Northwest Trail, Long Trail, Ice Age, North Country and Florida Trails.
> Answer: all four (PCT, AT, CDT, JMT), with the JMT as its own route. See the decisions log.

---

## Decisions log

| # | Decision | Date |
|---|---|---|
| Q1/Q2 | Global eventually. **UK first.** | 2026-12-28 |
| Q3 | Public app: day hikers through experienced long-distance hikers. | 2026-12-28 |
| Q4 | No monthly budget constraint. Assume the Workers Paid plan. | 2026-12-28 |
| Q5 | **OpenStreetMap** as the main route source. | 2026-12-28 |
| Q6/Q12 | **Official named routes only.** No custom route drawing and no routing engine. | 2026-12-28 |
| — | Start with a pilot of a few big named routes, then expand. Data and frontend are built in parallel. | 2026-12-28 |
| — | **Datasets are independent.** Routes and places to stay have no coupling at import. They're joined at query time or in the UI. | 2026-12-28 |
| — | **No cross-dataset precomputation for now.** Revisit once features and UX mature. | 2026-12-28 |
| Q7 | National and regional routes first, **local routes later**. | 2026-12-28 |
| Q8 | Include all categories of places to stay, **hotels included**. Filtering comes later. | 2026-12-28 |
| Q9 | Link out for booking. No live availability. | 2026-12-28 |
| Q10 | No known UK sources. Use OSM plus the supplements in 1.5. | 2026-12-28 |
| Q11 | **No accounts in v1.** Anonymous plans with share links. Accounts later. | 2026-12-28 |
| Q13 | Per-day target by **distance or time**, adjustable for each day. Rest days and planning rules supported. | 2026-12-28 |
| Q14 | **Route name search only** in v1. No place search or geocoding. | 2026-12-28 |
| Q15 | **Server-rendered pages** (React Router v7 framework mode). | 2026-12-28 |
| Q16 | **Fully mobile responsive from the start.** Offline wanted: online by default, with the option to save a planned trip offline. | 2026-12-28 |
| Q17 | Switchable units, km by default with miles alongside. | 2026-12-28 |
| Q18 | No branding yet. Use the basic design in 1.9. | 2026-12-28 |
| Q19 | Stack: TypeScript, React Router v7, MapLibre, Tailwind, D1/R2/KV. | 2026-12-28 |
| Q20 | Import jobs on **GitHub Actions**. | 2026-12-28 |
| Q21 | **Spatial query approach deferred** until the places-along-route feature. Hyperdrive and PostGIS still an option. | 2026-12-28 |
| Q22 | Code on GitHub. `questionablefocus.com` is already a Cloudflare zone. | 2026-12-28 |
| Q23 | **Production only.** Merging to `main` deploys to production. Per-PR previews, on a separate preview Worker. | 2026-12-28 |
| Q24 | Analytics deferred. | 2026-12-28 |
| Q25 | Pilot routes agreed, **plus the South Downs Way** (you know it well, so it's our ground truth). | 2026-12-28 |
| Q26 | Wild-camping guidance deferred. | 2026-12-28 |
| Q27 | Route books are **hand-crafted**, with a small admin tool. | 2026-12-28 |
| — | Data storage partitioned **by country**. | 2026-12-28 |
| Q28 | **Places: one D1 database per country. Routes, plans and route books: one global `core` database.** | 2026-12-28 |
| Q29 | Code in the `questionablefocus/hiking` GitHub repo (private, owned by the questionablefocus org). | 2026-12-28 |
| Q30 | App name: **Hiking**. | 2026-12-28 |
| — | Research: UK extract includes Northern Ireland. Bothies from OSM only. Cross-check against Natural England and NRW (OGL). Previews use Workers Previews. Licence obligations in 1.12. | 2026-12-28 |
| Q31 | ODbL 4.6: **keep the repo private and provide a database dump on request.** The `/data` page states the offer and gives a contact address. | 2026-12-28 |
| Q32 | **No ads, ever. Possibly paid features later.** Third-party services must allow commercial use, or we budget for their paid plans (e.g. Open-Meteo). | 2026-12-28 |
| — | React Router **v8** (current release) instead of v7. Cloudflare Vite plugin pinned to v1, because v2 needs the `cf` CLI. Health endpoint reports a build-time commit SHA. | 2026-12-28 |
| — | Spike: the **import jobs use Python** (uv, pyosmium, shapely, rasterio), not TypeScript. One package per dataset. | 2026-12-28 |
| — | Spike: **Copernicus GLO-30 with a 3 m climb threshold**, profiles stored unsmoothed. OS Terrain 50 dropped. | 2026-12-28 |
| — | Spike: **main route = the OSM main line**. Official options and alternatives are separate `variant` rows. | 2026-12-28 |
| — | Spike: places leave out `camp_pitch` and **bus stops** (until a transport feature). Areas are stored at their centroid, and duplicates are merged. | 2026-12-28 |
| — | Spike: data model additions in 1.7 (slug, kind, official distance, data-quality fields, length-weighted difficulty and surface, route aliases, place snapshots in plans). | 2026-12-28 |
| Q33 | South Downs Way places list checked by the user and looks good, so **OSM alone is good enough for places to stay** in v1. | 2026-12-28 |
| — | Data request contact for the `/data` page: **hiking@questionablefocus.com**. | 2026-12-28 |
| — | Paces: relaxed is 0.8× Tobler speed, average is 1.0×, fast is 1.2×. Times exclude breaks. | 2026-12-28 |
| — | Variant ways with no relation of their own aren't imported for now. Old slugs redirect through `route_aliases`. | 2026-12-28 |
| — | **Recommended days replace the pace selector.** Days = total walking hours ÷ a daily walking budget, calibrated so the South Downs Way (the user walked it in 7 days) comes out at 7. Day routes show walking time instead. | 2026-12-28 |
| Q21 | **Places along a route use D1 first**: chunk the route into boxes, query places in each, then work out exact distances in the Worker and cache the result. PostGIS through Hyperdrive only if that proves too slow. | 2026-12-28 |
| — | **Stay on Workers Free.** Imports are diff-based with per-run write budgets and roll out gradually. KV caches are replaced by the Cache API. Tiles are served from a public R2 domain. (Triggered by hitting the D1 daily write limit on 2026-12-28.) | 2026-12-28 |
| — | **Stay on the free plan as long as possible.** Don't buy our way out of limits. | 2026-12-29 |
| — | Routes open with **no place pins**. Place types load on demand, and saved preferences wait for accounts (A3.1). | 2026-12-29 |
| — | **Planning UX v2 (A4.2):** days and/or distance per day, visible segments, unranked places near each night, starred places, and a plan summary. Plans reference routes and places by ID with snapshots, and are never coupled to them. | 2026-12-29 |
| — | **Basemap parked.** Prefer someone else's hosted tiles over hosting our own. The places lookup is separate from map tiles and still needed. | 2026-12-29 |
| Q29/Q31 | **Repo made public** (2026-12-29) after the org's free GitHub Actions minutes for December ran out. Hiking used ~1,490 of 2,000 in two days, almost all on CI. Public repos get unlimited minutes. The ODbL 4.6 "method" is now public in the repo; data dumps on request via hiking@questionablefocus.com still stand. The user plans to make the repo private again in future, so CI is being made cheaper anyway: docs-only changes skip CI, superseded runs are cancelled, e2e runs only on app changes, `main` only deploys, and previews need a `preview` label. | 2026-12-29 |
| — | Planner v2 replaces v1 entirely. v1 plans return 404, and v1's automatic rules ("prefer campsites", "indoors every Nth night") are dropped. Starred places are a flat list of snapshots, grouped under the night within 3 km of them; any others show under "Other starred places". Up to 40 walking days and 300 starred places per plan. | 2026-12-29 |
| — | Next data-track routes: the **Caminos to Santiago** and the **Tour du Mont Blanc** (D5). | 2026-12-29 |
| Q28 (revised) | **Places for every country go in one shared places database** with a `country` column. A database per country won't fit D1's free limit of 10 databases. | 2026-12-29 |
| — | D5: the **Norte and Primitivo continue to Santiago** along the Francés. The **coastal Portugués is skipped** until OSM is fixed. The 3 m climb rule stays for now (Camino climbs come out 20–35% above Gronze's figures; check against GPS tracks later). | 2026-12-29 |
| — | **Route families:** name-matched, geometry-confirmed sections become stages, and links become "alternatives and links" under their main route. Only main routes appear in the main list. | 2026-12-30 |
| — | **Home browsing reads static overview files from R2**, written by the routes import, not D1 per map move. Walking times are computed at import. | 2026-12-30 |
| — | Merged duplicate stages use the clean slug; the old one redirects. D5 titles use English common names, with the local OSM name as a subtitle. | 2026-12-30 |
| — | **Pages are cached at the edge**, keyed on URL, deployed version and data version; pages carry no per-user state. Cold uncached renders stay over 10 ms CPU, accepted while every request succeeds; pre-rendering to R2 waits until CPU-limit errors appear. | 2026-12-30 |
| — | **A6 route books:** `/admin` behind Cloudflare Access with the user as the only admin, signing in by emailed one-time code. Starter books are seeded as drafts. No cover images for now. | 2026-12-30 |
| Q36 | **Route book pages get a map** of the book's routes, drawn from the overview route lines, with the map-page layout. | 2026-12-30 |
| — | **Attribution consolidated:** maps show "© OpenStreetMap", the basemap credit and a "Sources and licences" link; pages without a map get one short footer line; the full notices (Copernicus, ODbL, data dump offer) live on `/data`. GPX files keep their notices. | 2026-12-30 |
| Q7 (revised) | **No local routes.** The focus is major named multi-day routes; D4 is removed. | 2026-12-30 |
| — | **Accounts wait for the shared Questionable Focus sign-in** at `auth.questionablefocus.com`, which the user is building in a separate repo. | 2026-12-30 |
| — | **Accounts (A9) use the shared Questionable Focus sign-in, and signing in is optional.** Signed in, you get "My plans" and remembered place types; anonymous plans and share links work as before. Data is keyed on the account ID only, never on email. Admin stays on Cloudflare Access. Production showed no sign-in until the auth service went live (A9 "Go-live"), and PR previews never point at a fake sign-in. | 2026-12-30 |
| — | **The page cache skips any request carrying the session cookie** (reading and keeping), and signed-in pages are `private, no-store`, so a personal page is never cached or served to anyone else. Signed-out visitors carry no session cookie, so their cache hit rate is unchanged. Pages also say `Vary: Cookie`, so browsers don't reuse a signed-out copy after signing in. | 2026-12-30 |
| — | **Owners can delete their plans** (A9b), after a confirmation tick, from the plan's page. Deleting removes the plan, so its link stops working for everyone and shows "This plan was deleted, or doesn't exist". Only the owning account can delete, from hiking's own pages. Pages showing a plan (its summary, or the planner started from it) name it, and the page cache checks the plan still exists before serving their kept copies, so a deleted plan stops at once everywhere, under any URL; browsers revalidate those pages (`no-cache`). "Save a copy to My plans" needs no Turnstile but shares the save rate limit, per account. | 2026-12-30 |
| — | ~~**Signed in, place types are remembered** (A9c, the A3.1 deferral):~~ Superseded by A11 (2026-12-31): the place types shown are a setting, kept on the device or with the account. routes and the planner open with the kinds of place last switched on, for the account, on any device. Signed out, routes still open with none. One row per account, written a second after the last change (30 changes a minute at most) and read by the root loader on every signed-in page load, even pages without place chips: one primary-key row, cheaper than a request of its own. | 2026-12-30 |
| — | **Next countries: the USA's long trails**, starting with the Pacific Crest Trail (D6). | 2026-12-30 |
| Q37 | **US trails: PCT, AT, CDT and JMT.** The JMT is its own route; named CDT alternates are variants. | 2026-12-30 |
| — | **US places come from trail corridors**, not whole states: 5 km for places to stay, shelters and water, 20 km for resupply, in the first load. | 2026-12-30 |
| — | **Thru-hike length** is shown in months for routes beyond 40 planner days, with a slower allowance for the AT. The planner plans thru-trails a section at a time. | 2026-12-30 |
| — | **Km stays the default unit everywhere**, including US routes; visitors can switch to miles. | 2026-12-30 |
| — | **US place lookups use a partial index** in the shared places database, not a separate database. | 2026-12-30 |
| — | **Short routes hidden:** main routes under 8 km are left out of browsing and search (the focus is multi-day routes). Their pages stay reachable by link. | 2026-12-30 |
| — | **No planner day limit** (replaces the 40 walking days from planner v2): a whole PCT, AT or CDT plan must work. | 2026-12-30 |
| — | **Very long routes are looked up a stretch at a time**: no whole-route places lookups on routes over ~1,000 km (CPU limit). | 2026-12-30 |
| — | **Resupply is shown up to 20 km** from the trail, the corridor it's loaded for; other place kinds stay at 5 km. | 2026-12-30 |
| — | **Plans need an account** (once sign-in is live): signed-out people sign in before the planner opens. Shared plan links stay readable by anyone. | 2026-12-31 |
| — | **Plans are edited in place at one permanent link**; others "Save a copy" to make their own. | 2026-12-31 |
| — | **Collaborators join by an invite link** the owner shares, not by email (no email service needed). | 2026-12-31 |
| — | **Live co-editing** for collaborators, with Durable Objects, rather than save-and-warn. | 2026-12-31 |
| — | **Edited plans save as you go**: the editor saves a plan's days and stars to its own link a couple of seconds after the last change (one row written per save, at most 60 a minute per account), rather than with a Save button. The format (version 2) is unchanged. | 2026-12-31 |
| — | **Joining a plan asks first**: an invite link opens a page offering "Join and edit" or "Save a copy to My plans instead", so it's clear which is which. At most 50 collaborators a plan. | 2026-12-31 |
| — | **Live co-editing merges field by field, the last edit winning**: the trip (stretch and days) is one field, each starred place another. Only plans with others on them are edited live; a plan of the owner's alone saves as they go. Durable Objects fit the free plan (spike in A10d's PR). | 2026-12-31 |
| — | **A settings page** holds km or miles, the place types shown, planner defaults and which route page sections show. | 2026-12-31 |
| — | **Settings work signed out**, kept on the device; signed in, they're kept with the account and win over the device's. Signed-out pages stay the same for everyone (the page cache); settings apply in the browser. | 2026-12-31 |
| — | **The route page's layout** (A11b audit): three facts, "Plan a trip" as the one filled button with a small GPX button beside it, and everything else after the elevation profile folded into closed disclosures, on mobile and desktop. Difficulty and surface are folded, not hidden, by default. | 2026-12-31 |
| — | **Places along a route list the first 10**, with "Show all (N)": the map already shows every place. | 2026-12-31 |
| — | **Route page sections are shown or hidden** in settings (no "open by default" choice). | 2026-12-31 |
| — | **The map's credits stay on its face on phones** (PLAN 1.12: visible without interaction), as one or two short lines with every licence credit, not MapLibre's compact button, which hides them after the first drag. | 2026-12-31 |
| — | **The place types shown are a setting** (A11), replacing A9c's remembered types: chosen on `/settings` for every route, signed in or not. The planner starts from them; switching kinds in the planner is for that plan alone. | 2026-12-31 |
| — | **Planner defaults are their own settings**: the days a new plan starts with (each route's recommended days, or a usual distance a day, 5 to 60 km) and the places near each night, apart from the places along routes (none until chosen). They use the places' distance. A saved plan keeps its own. | 2026-12-31 |
| — | **The planner's layout** (A11c audit): one next step at a time. The pace (days and km a day) first, with the stretch and direction and the places near each night folded behind what's chosen; then the days as short rows that open; and saving, or the editor's status and "Done", in a bar kept at the panel's foot. The places distance stays in the places fold, per plan. Places are looked up only for opened days. No start date. | 2026-12-31 |
| — | **No units switch in the planner**: units live in settings. Leaving the planner unsaved loses the plan today (as "Route books" did); A10 keeps an unsaved draft per route. | 2026-12-31 |
| — | **Cached pages carry no visitor's query** (A12): the header's "Sign in" comes back to the page's path in the server's HTML, and the browser adds the visitor's own query once hydrated, rather than leaving queries out or making pages uncacheable. Without JavaScript, signing in comes back to the page without its query. | 2026-12-31 |
| — | **"Sign in" is a quiet header button** (A12), like "Route books" and the settings icon, not an outlined one: browsing needs no account, and "Plan a trip" already asks people to sign in when they need to, so the header stays calm and its controls read as one set. | 2026-12-31 |
| — | **Route books is an icon on phones, an icon with its words on wider screens** (A12): a book alone could mean a guide or help, and wider screens have the room, so the words stay there. | 2026-12-31 |
| — | **`.npmrc` falls back to a placeholder token**, `${NODE_AUTH_TOKEN:-no-token}`, as the auth guide recommends: with a bare `${NODE_AUTH_TOKEN}` and no token, pnpm warned on every command and ignored the whole `.npmrc`. Without a token an install of the client now fails plainly with a 401; `npm` itself (and `pnpm view`) doesn't understand the form. Dependabot drops lines with `${...}`, so it's unaffected (A9). | 2026-12-31 |
