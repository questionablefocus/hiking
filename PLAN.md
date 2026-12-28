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
- No hard budget, so we assume the Workers Paid plan.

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

Expansion after the pilot: all `nwn` + `rwn` routes in the UK, then `lwn` local routes (many more, mostly shorter day walks), then other countries.

**UK cross-check sources** (for checking our geometry and distances, not as main data). Details are in [docs/data-sources.md](docs/data-sources.md).
- England: Natural England "National Trails (England)", under the Open Government Licence (OGL). Covers 14 trails, including Offa's Dyke and the Coast to Coast.
- Wales: Natural Resources Wales "National Trails" (OGL, 3 trails).
- Scotland: no open geometry dataset, so we compare against published distances only.
- Not the nationaltrail.co.uk GPX files: their terms allow non-commercial use only and forbid data mining.

**Hard parts the route importer must handle:** OSM stores a route as an unordered set of path segments, so we have to join them into a continuous line in the right order. It also has to cope with gaps, alternative and variant sections, and routes split into a parent relation with stage relations under it.

### 1.4 Elevation

Elevation is a property of the route itself, not a link between datasets, so we calculate it at import time:
- Resample the route line every ~25 m, look up the elevation, smooth it, then store the profile plus the totals (ascent, descent, min, max).
- Default height data: **Copernicus GLO-30** (global, so it stays consistent when we expand).
- UK alternative to compare in the spike: **OS Terrain 50** (OGL). For each pilot route we'll check total ascent against published figures and pick whichever is more accurate.

### 1.5 Places to stay and other points of interest

A separate dataset from routes. Main source: OSM, imported from the same country extracts by its own job. All of these categories are included, and filtering comes later.

| Category | OSM tags |
|---|---|
| Campsite | `tourism=camp_site`, `tourism=camp_pitch` |
| Bothy or unstaffed hut | `tourism=wilderness_hut`, `amenity=shelter` + `shelter_type=basic_hut` |
| Staffed hut | `tourism=alpine_hut` (rare in the UK, matters globally) |
| Hostel | `tourism=hostel` |
| B&B or guest house | `tourism=guest_house` |
| Hotel | `tourism=hotel` |
| Water | `amenity=drinking_water`, `natural=spring` |
| Resupply | `shop=convenience\|supermarket` |
| Food and drink | `amenity=pub\|cafe` |
| Transport | railway stations, bus stops |

Bothies come from OSM `tourism=wilderness_hut` only. The Mountain Bothies Association publishes no open dataset or reuse terms. Wild-camping guidance is deferred (see the decisions log).

Booking and live availability are out of scope. We link to each place's own website (from the OSM `website` and `url` tags).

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
| Import jobs | **GitHub Actions on a schedule** | Uses osmium and TypeScript import scripts, writing to D1 and R2. Workers can't process PBF files (128 MB memory limit). Moving to Cloudflare Containers + Workflows is an option later. |
| Admin | **Cloudflare Access** in front of `/admin` | Protects the route-books admin without building accounts. Free for up to 50 users. The Worker must validate the Access JWT itself, because `ctx.access` isn't passed to Workers that serve static assets. |

**Spatial queries ("places near this route") are deferred** until we build that feature (A3). Options then: a grid-cell index in D1 with exact distances worked out in the Worker, or PostGIS through Hyperdrive. For now the places tables just store latitude and longitude.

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

```
core.routes
  id              "osm:relation:12345"   (stable, source-prefixed)
  source, source_ref, countries ["gb"]
  name, ref, network, operator, website, waymark
  distance_m, ascent_m, descent_m, min_ele_m, max_ele_m
  roundtrip, sac_scale_max
  bbox (min_lon, min_lat, max_lon, max_lat)
  parent_id       (for stage sub-relations)
  geometry_key, profile_key   → R2
  imported_at, source_updated_at

places-<cc>.places
  id              "osm:node:678" | "osm:way:910"
  source, source_ref
  category        (campsite | bothy | hut | hostel | guesthouse | hotel |
                   water | shop | pub | cafe | station | bus_stop | …)
  name, lat, lon
  attributes      JSON (fee, capacity, opening_hours, website, phone, …)
  imported_at, source_updated_at
```

No foreign keys between routes and places. Plans and route books hold route and place IDs.

### 1.8 Walking time

Tobler's hiking function, applied segment by segment along the elevation profile, with a user pace setting (e.g. relaxed, average, fast). Naismith's rule shown alongside if it's useful.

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
- **"© OpenStreetMap" on every map**, linked to the copyright page. It must be visible without the user interacting, and it applies offline too. Attach it to our own route and places layers as well as the basemap.
- **Elevation credit wherever a profile or ascent figure appears.** Use Copernicus's "produced using…" notice, or the OS credit if we choose OS Terrain 50.
- **A `/data` licences page**, linked from the footer, with every source's full notice. It also states that our routes and places data is an ODbL *derivative database*, and offers a copy of that data on request (ODbL 4.6). The repo stays private, so the page needs a contact address for requests (to set up with the `/data` page).
- **Licence notices inside every GPX file**, which we treat as ODbL database extracts.
- **Don't mix sources** within a property. For example, never fill elevation gaps from OSM `ele` tags.

### 1.13 Cycling suitability (bonus, later)

Derived from the per-way OSM tags along a route (`bicycle`, `mtb:scale`, `surface`, `smoothness`, `highway`) and shown as a breakdown, e.g. "60% gravel-bike friendly". It's intrinsic route data, so it gets calculated by the route import job.

---

## Part 2: Roadmap

After Phase 1, the **Data** and **App** tracks run in parallel. App work uses whatever data the data track has produced so far, starting with seeded fixtures.

### Phase 0: Data spike *(next)*
**Goal:** prove the data approach on the pilot routes before building anything permanent.
- [ ] Find the OSM relation IDs for the 9 pilot routes. Note which are single relations and which are parent relations with stages.
- [ ] Download the Great Britain extract and pull out the pilot relations plus all place and POI tags (osmium).
- [ ] Join each route into a line. Record gaps, variants, and the calculated distance against the official distance.
- [ ] Elevation profiles from Copernicus GLO-30 and OS Terrain 50. Compare total ascent with published figures and choose the height data and smoothing.
- [ ] Count places to stay within 1, 2 and 5 km of each pilot route, by category. Produce a South Downs Way list for you to check against what you know.
- [x] Check the licences on the Natural England, NatureScot and Mountain Bothies Association datasets. See [docs/data-sources.md](docs/data-sources.md).
- **Output:** a findings section in this file.

### Phase 1: Skeleton and deploy ✅ *(done, PRs #5–#11)*
**Goal:** a mobile-friendly map live at `hiking.questionablefocus.com`.
- [x] GitHub repo: `questionablefocus/hiking` (private).
- [x] React Router v8 (the successor to v7's framework mode) + Cloudflare Vite plugin v1, TypeScript, pnpm, Tailwind, oxlint and oxfmt.
- [x] Basic layout (1.9): full-screen MapLibre map, bottom sheet on mobile and side panel on desktop, OpenFreeMap basemap, attribution, units toggle.
- [x] D1 `core` and `places-gb` (with migrations), R2 and KV bindings, plus `hiking-preview-*` copies for previews.
- [x] Test harness: `@cloudflare/vitest-plugin` and Playwright (mobile and desktop).
- [x] GitHub Actions: lint, typecheck, tests and end-to-end on every PR. Production deploy on merge to `main`, with a health check. Workers Previews per PR (1.10). Ruff and pytest for `data-spike/`.
- [x] Dependabot (npm, GitHub Actions, uv), with alerts and security updates switched on.
- [x] Custom domain.
- [x] README "Development" section.

**Follow-ups in progress:** attribution visible in every mobile sheet position, the `/data` licences page, and branch protection on `main`.

### Data track
**D1. Route import v1 (pilot)**
- [ ] Turn the spike scripts into the route import job: config of relation IDs → PBF → join → measure → elevation → `core.routes` + R2 objects.
- [ ] Idempotent: upsert by ID, remove routes that have dropped out.
- [ ] Scheduled GitHub Action (weekly).
- [ ] Fixture-based tests.

**D2. Places import v1 (UK)**
- [ ] A separate job: `united-kingdom-latest.osm.pbf` → cut to the country boundary → filter by POI tags → `places-gb`.
- [ ] Its own schedule (weekly).
- [ ] Tests on fixtures.

**D3. All UK national and regional routes**
- [ ] Switch from the pilot ID list to all `nwn` + `rwn` hiking relations in the UK, keeping an override list for exclusions and fixes.
- [ ] A data quality report per import (routes that failed to join, large distance mismatches).

**D4. UK local routes**
- [ ] Add `lwn` routes, checking data quality, since local routes vary a lot.

**D5. More countries**
- [ ] Ireland next (an obvious neighbour), then others. Each new country is a new `places-<cc>` database plus routes added to `core`.

### App track
**A1. Browse and search**
- [ ] Map shows routes in the current view (GeoJSON from the API for now).
- [ ] Route name search (FTS). No place search in v1.
- [ ] Route list with distance, ascent and walking time.
- [ ] Filters: distance, ascent, difficulty, loop or linear.

**A2. Route page** (server-rendered, shareable URL)
- [ ] Stats, description, waymark, operator and website links.
- [ ] Elevation profile chart linked to the map in both directions (hovering one highlights the matching point on the other, with touch support on mobile).
- [ ] Walking time with a pace setting.
- [ ] Stage sub-routes, where they exist.
- [ ] GPX download.
- [ ] Attribution (1.12) and how fresh the data is.
- [ ] `/data` licences page.
- [ ] Meta tags and a link-preview image for sharing.

**A3. Places to stay along a route**
- [ ] Decide on the spatial query approach: D1 grid cells or PostGIS through Hyperdrive (deferred until now).
- [ ] `GET /api/routes/:id/places?radius=…&categories=…` (queries the `places-<cc>` database for each country the route passes through).
- [ ] Map markers plus a list sorted by km along the route, with distance off the route.
- [ ] Basic category filters.

**A4. Multi-day planner v1**
- [ ] Choose direction and start and end points on a route.
- [ ] Per-day target by **distance or time**, set once for the whole trip and adjustable for each day.
- [ ] Rest days.
- [ ] Planning rules, e.g. "indoor stay every Nth night" and "prefer campsites".
- [ ] Automatic stage split that snaps each day's end to a suitable nearby place to stay.
- [ ] Manual adjustment: move stage ends, choose a different overnight stop.
- [ ] Itinerary: for each day, distance, ascent and descent, estimated time, where you're sleeping, water and resupply on the way, and that day's elevation profile.
- [ ] Save without an account, behind an unguessable share link (Turnstile on creation).
- [ ] GPX export (track plus overnight waypoints, or one track per day). Printable view.

**A5. Offline**
- [ ] Self-hosted Protomaps basemap: a UK extract down to zoom 15 as PMTiles on R2, served by the Worker on the custom domain, with fonts and sprites in the same bucket. This can be done earlier, so the map style only has to be built once.
- [ ] PWA: installable, with a service worker.
- [ ] "Save for offline" on a plan: stores the plan, route geometry, profile, places, and map tiles for a corridor along the route (e.g. ±3 km, up to zoom 15). Shows the download size first.
- [ ] Manage saved trips and storage. Ask the browser for persistent storage so iOS doesn't clear it.
- [ ] Works with no signal: map, itinerary, and your position on the route (GPS).

**A6. Route books + admin**
- [ ] `/admin` behind Cloudflare Access.
- [ ] Create, edit and order route books: title, area, intro text, cover image, a hand-picked list of routes.
- [ ] Public route book pages (server-rendered) and a browse page.

### Later
- **Accounts:** saved plans and "My plans" (provider to decide then).
- **Places filtering:** richer filters (price, facilities, opening times).
- **Wild-camping guidance** per area.
- **Map performance:** a route overlay as PMTiles once GeoJSON gets too heavy. Hillshade and terrain.
- **Precompute and cache** places-near-route and other slow queries, once the UX settles.
- **Cycling suitability** (1.13).
- **Analytics** (to decide then).
- **Extras:** weather per stage (Open-Meteo; a paid plan once any paid features exist), sunrise and sunset, public transport to trailheads, natural-language search (Workers AI).

---

## Part 3: Open questions

Answered questions have moved to the decisions log. Numbers are kept stable.

None right now. New questions get added here as they come up.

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
