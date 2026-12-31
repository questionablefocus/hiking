# Database schema

The D1 tables, by database. Migrations live in `migrations/<database>/` and are applied by `scripts/apply-d1-migrations.ts` (see the README's Deploys section). The design is in [PLAN.md](../PLAN.md) 1.7.

## core

The global `core` database (`hiking-core` in production, `hiking-preview-core` for previews). Routes from every country, saved trip plans and route books live here. Migrations: [`0002_routes.sql`](../migrations/core/0002_routes.sql) and [`0003_routes_import.sql`](../migrations/core/0003_routes_import.sql), [`0004_route_slug_aliases.sql`](../migrations/core/0004_route_slug_aliases.sql), [`0005_routes_diff_load.sql`](../migrations/core/0005_routes_diff_load.sql), [`0006_plans.sql`](../migrations/core/0006_plans.sql), [`0007_route_local_names.sql`](../migrations/core/0007_route_local_names.sql), [`0008_route_books.sql`](../migrations/core/0008_route_books.sql), [`0009_plan_owners.sql`](../migrations/core/0009_plan_owners.sql), [`0010_account_preferences.sql`](../migrations/core/0010_account_preferences.sql), [`0011_plan_collaborators.sql`](../migrations/core/0011_plan_collaborators.sql), [`0012_account_settings.sql`](../migrations/core/0012_account_settings.sql) and [`0013_place_categories_in_settings.sql`](../migrations/core/0013_place_categories_in_settings.sql). (0011 came after 0012 was applied; `wrangler d1 migrations apply` applies any migration not yet applied, by name.)

### `routes`

One row per route, stage or variant. Written only by the routes import job (`pipelines/routes`), which upserts by `id` and deletes rows that drop out of a run. Geometry and elevation profiles are R2 objects, not columns.

| Column | Type | Meaning |
|---|---|---|
| `id` | TEXT, primary key | Source-prefixed ID: `osm:relation:<relation id>`. Not guaranteed stable (OSM relations get deleted and recreated), so public URLs use `slug`. |
| `slug` | TEXT, unique | URL slug, e.g. `south-downs-way`. Generated deterministically from the name by the import job. |
| `kind` | TEXT | `route` (a whole route), `stage` (a stage sub-relation of a route) or `variant` (an official alternative or deviation, from its own OSM relation). Variant ways that sit inside a route relation without a relation of their own are intentionally not imported yet. |
| `parent_id` | TEXT or NULL | For stages and variants, the `id` of the route they belong to, or of the stage they sit in: routes grouped by name can nest a section under an OSM stage, or a link under a section (two levels; see the routes pipeline README, "Route families by name"). NULL exactly when `kind = 'route'` (enforced by a check). Not a foreign key, so the import can write rows in any order. |
| `position` | INTEGER or NULL | 0-based order of a stage within its parent, in walking order. Variants may use it for display order. NULL for `kind = 'route'`. |
| `source` | TEXT | Where the row came from: `osm`. |
| `source_ref` | TEXT | The object in the source: `relation/<id>`. |
| `countries` | TEXT (JSON array) | ISO 3166-1 alpha-2 codes, lower case, of the countries the route passes through, e.g. `["gb"]` or `["es", "fr"]`: those of the Geofabrik extracts its ways were found in. |
| `name` | TEXT | The name the app shows: the run config's `display_name` (a common English name, for configured routes), else OSM `name:en`, else OSM `name`. |
| `local_name` | TEXT, nullable | OSM `name`, in the local language, when it differs from `name`, e.g. `Camiño Francés` under `Camino Francés`. Shown as a subtitle and searched. Added in migration 0007. |
| `ref` | TEXT or NULL | Short reference (OSM `ref`), e.g. `SWCP`. |
| `network` | TEXT or NULL | OSM `network`: `iwn`, `nwn`, `rwn` or `lwn` (international, national, regional, local). |
| `operator` | TEXT or NULL | OSM `operator`, e.g. `National Trails`. |
| `website` | TEXT or NULL | OSM `website`. |
| `waymark` | TEXT or NULL | OSM `osmc:symbol`, e.g. `black:brown:white_circle`. |
| `distance_m` | INTEGER | Walking distance in metres, measured on the full-resolution line. Excludes ferry crossings and holes in the data. |
| `distance_official_m` | INTEGER or NULL | The official distance, parsed from the OSM `distance` tag (km unless the tag says otherwise). Shown as "official distance" and used in quality checks. |
| `ferry_m` | INTEGER | Total length of ferry crossings, in metres. 0 for most routes. |
| `piece_count` | INTEGER | Number of continuous walkable pieces. 1 means the route joined into a single line. Holes in the data and ferry crossings each start a new piece. |
| `max_gap_m` | INTEGER | Largest hole in the data between two pieces, in metres (ferries not counted). 0 when there are none. |
| `ascent_m`, `descent_m` | INTEGER or NULL | Total climb and descent in metres: Copernicus GLO-30 heights every 25 m, counting only rises and falls of 3 m or more (the climb rule in PLAN 1.4). |
| `min_ele_m`, `max_ele_m` | INTEGER or NULL | Lowest and highest point, in metres above sea level. |
| `roundtrip` | INTEGER (0 or 1) | 1 for loops (OSM `roundtrip=yes`). |
| `sac_scale_share` | TEXT (JSON object) | Share of the route's length per OSM `sac_scale` value, in percent, e.g. `{"hiking": 81.2, "mountain_hiking": 12.5, "unknown": 6.3}`. Untagged ways count as `unknown`. Replaces the spike's `sac_scale_max`, which one mistagged way could skew. |
| `surface_share` | TEXT (JSON object) | Share of the route's length per OSM `surface` value, in percent, same shape as `sac_scale_share`. |
| `min_lon`, `min_lat`, `max_lon`, `max_lat` | REAL | Bounding box in WGS84 degrees. Indexed (`routes_bbox`) for "routes in this map view" queries. |
| `geometry_key` | TEXT | R2 key of the simplified route line: `routes/osm-relation-<id>/geometry.geojson`. |
| `profile_key` | TEXT | R2 key of the elevation profile: `routes/osm-relation-<id>/profile.json`. |
| `imported_at` | TEXT | ISO 8601 UTC time of the import run that last changed the row. A run that finds a route unchanged doesn't rewrite it (D1 limits rows written), so this is when its data last changed, not the latest run; that's in `import_runs`. |
| `source_updated_at` | TEXT or NULL | ISO 8601 UTC time of the latest edit to the relation, its stages or its ways. |

Indexes: `routes_bbox (min_lon, max_lon, min_lat, max_lat)` and `routes_parent (parent_id, kind, position)` for listing a route's stages and variants in order.

The R2 object formats (GeoJSON pieces, the 25 m profile and how to compute climb for a stretch of it) are documented in [`fixtures/seed/routes/README.md`](../fixtures/seed/routes/README.md), and the import job writes the same formats.

A row longer than 200 km also has its line in **along-route sections**, `routes/osm-relation-<id>/along/<n>.json`, so a places lookup near one night's stop reads a few kilometres of line rather than parsing a 4,000 km trail's whole line and profile (`pipelines/routes/src/hiking_routes/along_sections.py`). Section `n` covers `n × 50 km` to `(n + 1) × 50 km` along the route: `{"route_id", "from_m", "to_m", "pieces": [{"points": [[lon, lat], …], "along_m": [metres along the route, …]}]}`. Its pieces are the stretches of the 10 m line (`geometry.geojson`) in it, plus the point either side, so the segments crossing its ends are in both sections. `along_m` is worked out exactly as the app's `profileDistancesOfPoints` does. Shorter rows have none.

### `routes_fts`

An FTS5 index on `routes.name`, `routes.local_name` and `routes.ref`, for route name search (`local_name` since migration 0007). It's an external-content table (`content = 'routes'`, `content_rowid = 'rowid'`), so it holds no copy of the text: triggers on `routes` keep it in step on insert, delete and on updates to `name`, `local_name` or `ref`. Join back with `routes.rowid = routes_fts.rowid`:

```sql
SELECT routes.* FROM routes_fts JOIN routes ON routes.rowid = routes_fts.rowid
WHERE routes_fts MATCH 'downs' ORDER BY rank;
```

Write to `routes` with `INSERT … ON CONFLICT (id) DO UPDATE`, never `INSERT OR REPLACE`: a replace deletes the old row without firing the delete trigger (SQLite only fires it with recursive triggers on), which would leave a stale entry in the index. `wrangler d1 export` can't export databases with virtual tables, so drop `routes_fts` from a copy first if you need an export.

After each load the import job runs the index's `integrity-check` (reads only) and warns if it fails, for example if a `VACUUM` renumbered `routes` rowids (the primary key is text). Then rebuild it by hand with `INSERT INTO routes_fts (routes_fts) VALUES ('rebuild')`: a rebuild rewrites the whole index (a few thousand rows written), so the job never does it on its own.

### `route_aliases`

Old route IDs that now point at another route, so links and saved plans survive an OSM relation being deleted and recreated under a new ID, or a route being merged into the stage it duplicates (route grouping).

| Column | Type | Meaning |
|---|---|---|
| `old_id` | TEXT, primary key | A route ID that no longer exists in `routes`. |
| `new_id` | TEXT | The route that replaced it. Indexed. |
| `created_at` | TEXT | ISO 8601 UTC time the alias was recorded. |

### `route_slug_aliases`

Old slugs of routes that are still there under a new slug, so `/routes/<old-slug>` can redirect. The import job adds one whenever a route keeps its ID but its slug changes (a stage or variant renamed in OSM, or a slug clash resolved differently), and when a route is merged into the stage it duplicates (the stage takes the cleaner of the two slugs, and the other redirects to it). When OSM recreates a relation under a new ID, the old ID goes into `route_aliases` and the route usually keeps its slug; any older slug aliases are repointed at the new ID. A slug alias is dropped once that slug belongs to a route again, or when its route leaves the import.

| Column | Type | Meaning |
|---|---|---|
| `old_slug` | TEXT, primary key | A slug no route has any more. |
| `route_id` | TEXT | The `id` of the route it now belongs to. Indexed. |
| `created_at` | TEXT | ISO 8601 UTC time of the import run that recorded it. |

Redirect lookup, when no route has the requested slug:

```sql
SELECT routes.slug FROM route_slug_aliases JOIN routes ON routes.id = route_slug_aliases.route_id
WHERE route_slug_aliases.old_slug = ?;
```

### How the routes import writes

The import reads the live `routes` rows and the two alias tables, compares them with its run, and writes only the differences. A run owns the routes passing through its extracts' countries (`countries`): the UK run and the D5 run abroad never change or delete each other's routes, a run can't take a slug another run's route holds, and each keeps the other's entries in the overview as they are. The differences are inserts, updates of the changed columns, deletes, and the alias upkeep. D1's free plan allows 100,000 rows written a day across the account, and a run has a budget (`--max-rows-written`, default 20,000), so changes are applied a route family at a time (removals first, then `nwn`, `iwn`, `rwn` routes, each route before its stages and variants) until the next family would go over it. The rest wait for the next run, which is recorded in `import_runs` as `partial`. A run with nothing to change writes only its `import_runs` row. (`routes_staging`, used by the first version of the import, was dropped in migration 0005.)

### The browsing overview (R2)

The home page browses every main route at once, so the routes import also writes an overview of them (and every row's walking time) to R2 (`pipelines/routes/src/hiking_routes/overview.py`): no D1 reads and no per-route requests while someone moves the map. It's written after the rows load, and only when it changed. Files are named by a hash of their content, and `overview/current.json` is written last, so the app never reads half an overview.

| Key | Contents |
|---|---|
| `overview/current.json` | `{"routes": "<key>", "lines": "<key>", "walkingTimes": "<key>", "previous": {…}}`: the current set of files, and the set it replaced (kept for a rollback). Files neither set names are deleted once the new pointer is written. A pointer written before walking times were in the overview has no `walkingTimes`. |
| `overview/routes-<hash>.json` | An array, one entry per main route (`kind = 'route'`) at least 8 km long (`shortestListedMainRouteKm` in [`config/route-browsing.json`](../config/route-browsing.json); shorter ones keep their rows and pages but aren't browsed), in `slug` order (so the same routes make the same file whichever run writes it): `slug`, `name`, `localName` (OSM's local name when it differs, or null), `ref`, `network`, `countries` (array), `distanceM`, `ascentM`, `descentM`, `roundtrip` (boolean), `bbox` (`[west, south, east, north]`), `walkingSeconds` (Tobler's walking time over the profile, worked out exactly as the app does), `thruHikeTimeFactor` (only where the route's profile has a `thru_hike_time_factor`: how much longer than Tobler's time it takes a thru-hiker, for the thru-hike estimate) and `partNames`: the names of its stages, sections and variants without the route's name in front ("Section 03", "Hastings Link"), stages first in walking order, for name search. Names the import made up for unnamed rows ("variant 17910237") are left out. About 120 KB for the UK's 546 main routes (25 KB gzipped). |
| `overview/route-lines-<hash>.geojson` | A FeatureCollection of the line of each main route in the routes file: its 10 m line simplified to 50 m (MultiLineString, a line per walkable piece), coordinates to 4 decimal places, properties `slug` and `network`. About 2.1 MB for the UK (0.63 MB gzipped). |
| `overview/walking-times-<hash>.json` | An array, one entry per row of every kind (routes, stages and variants), in `id` order: `id`, `countries`, `walkingSeconds`, worked out exactly as the app does, and `thruHikeTimeFactor` where the row's route has one. The app shows walking times from it (lists, route pages, the planner's default days) rather than reading profiles. About 1,145 entries for the UK. |

A route that's new in a run but waits for a later one (over the write budget) is left out until it loads. A changed route that waits is shown as it is in the run but keeps its live slug, so its link works. A route whose removal waits drops out of the overview a run early (its page still works). If the current pointer can't be read for any reason other than not being there, the run stops rather than starting a fresh overview.

### `import_runs`

One row per import run that loaded its changes, so the app can say which extract and date the data was built from. The routes job writes it as the last statement of its load, so a failed load leaves no row. (`places-gb` has its own `import_runs` for the places job.)

| Column | Type | Meaning |
|---|---|---|
| `id` | INTEGER, primary key | Run number. |
| `dataset` | TEXT | `routes`. |
| `source` | TEXT | The extract the run read, e.g. `geofabrik:europe/united-kingdom`. |
| `source_timestamp` | TEXT or NULL | ISO 8601 UTC time the extract's data was cut (its `osmosis_replication_timestamp`). |
| `started_at`, `finished_at` | TEXT | ISO 8601 UTC. `started_at` is also every row's `imported_at`; `finished_at` is when the load into D1 finished. |
| `row_count` | INTEGER | Rows in `routes` after the run. |
| `status` | TEXT | `succeeded` when the run applied every change, or `partial` when it stopped at its write budget and left some for the next run. Only `succeeded` runs mean the data matches `source_timestamp`. |
| `pending_changes` | INTEGER | Row changes (inserts, updates, deletes) left for the next run. 0 when `succeeded`. Added in migration 0005. |

Index `import_runs_dataset_finished_at (dataset, finished_at)`. The latest complete data: `SELECT * FROM import_runs WHERE dataset = 'routes' AND status = 'succeeded' ORDER BY finished_at DESC LIMIT 1`.

### `plans`

Saved trip plans from the multi-day planner (`/routes/<slug>/plan`), shared by link at `/plans/<id>`. A plan saved while signed in belongs to that account ("My plans"); one saved while signed out belongs to nobody. Its owner can change it in place (`PUT /api/plans/<id>`, from its editor at `/plans/<id>/edit`; for a plan with others on it, its live room, `workers/plan-room.ts`, saves it the same way, a few seconds after the last edit), keeping its ID and so its link: `plan`'s `inputs`, `starred` and `updatedAt`, and `updated_at`, are rewritten by D1 itself (`json_set`), one row written per save, and the editor saves a couple of seconds after the last change (at most 60 saves a minute per account). A plan saved while signed out has no owner, so it never changes. An owner can also delete theirs. (Migration 0006's comment that rows are never updated predates editing in place.) Written by `POST /api/plans`, which, where signing in is on, takes saves only from a signed-in person (10 a minute per account), and where it's off (production until go-live), from anyone with a Cloudflare Turnstile token (10 a minute from one IP address), and by "Save a copy to My plans" (`POST /plans/<id>`), which copies a row to the signed-in account (10 a minute per account). Its owner can invite others to edit it with them (`plan_collaborators`, below). Migrations: [`0006_plans.sql`](../migrations/core/0006_plans.sql), [`0009_plan_owners.sql`](../migrations/core/0009_plan_owners.sql) and [`0011_plan_collaborators.sql`](../migrations/core/0011_plan_collaborators.sql).

| Column | Type | Meaning |
|---|---|---|
| `id` | TEXT, primary key | Unguessable: 16 random bytes (128 bits) in URL-safe base64, 22 characters. The only thing that gives access to a plan. |
| `route_id` | TEXT | The `routes.id` the plan is for, when it was saved. Indexed. |
| `route_slug` | TEXT | The route's slug when it was saved. The page looks the route up by `route_id` first, so later renames don't matter. |
| `version` | INTEGER | The version of the `plan` JSON format. Currently `2`. Version 1 plans, from the first planner, aren't shown any more (the page answers 404 for them). |
| `plan` | TEXT (JSON) | The plan, below. |
| `created_at`, `updated_at` | TEXT | ISO 8601 UTC. `updated_at` is the latest save, the same as `created_at` until the plan is first changed. The page cache serves a kept page of the plan only while it shows this save. |
| `owner_account_id` | TEXT, nullable | The account the plan was saved under: the shared Questionable Focus sign-in's account ID (`session.accountId`), never an email. Null for plans saved while signed out, which can't be claimed. Indexed with `created_at` (where set) for "My plans". |
| `owner_name` | TEXT, nullable | The owner's display name, from the sign-in's `name` (`planPersonOf`), so pages can say "Test Person's plan" or "Shared with you by Test Person". Never an email: an account with no name has null, shown as "Someone". Set when the plan is saved or copied, and kept up to date by the owner's own saves. Added in 0011. |
| `invite_token` | TEXT, nullable | The owner's "invite to edit" link's secret (`/plans/<id>/join/<token>`): 128 random bits, URL-safe base64. Null while the link is off. Making a new link replaces it, so the old one stops working. Changing it doesn't change `updated_at`. Added in 0011. |
| `copied_from_plan_id`, `copied_from_name` | TEXT, nullable | For a copy of someone's plan ("Save a copy to My plans"): the plan copied and its owner's `owner_name` then, for "Your copy of Test Person's plan". Null for a plan that isn't a copy. Added in 0011. |

`plan`, version 2:

```json
{
  "version": 2,
  "route": { "id": "osm:relation:77976", "slug": "south-downs-way", "name": "South Downs Way" },
  "inputs": {
    "direction": "forward", "fromKm": 0, "toKm": 163.575,
    "days": [{ "endKm": 23.4 }, { "endKm": 46.7 }, { "endKm": 46.7, "rest": true }, …, { "endKm": 163.575 }]
  },
  "starred": [
    { "id": "osm:node:…", "name": "The Bucks Head", "unnamedLabel": null, "category": "pub", "lat": 51.0, "lon": -1.2,
      "kmAlongRoute": 47.2, "distanceOffRouteM": 890, "website": "https://…", "phone": "+44 …",
      "osmUrl": "https://www.openstreetmap.org/node/…" }
  ],
  "createdAt": "2026-12-29T18:00:00Z",
  "updatedAt": "2026-12-29T18:00:00Z"
}
```

- `inputs` are the planner's inputs as the person left them (`TripInputs` in `app/lib/trip-plan.ts`). `direction`, `fromKm` and `toKm` are the stretch walked, in route km from the official start (`fromKm` < `toKm` either way round), within the route's length.
- `inputs.days` is the trip in order (`TripDay`): a walking day ends at `endKm`, and a rest day (`"rest": true`) is spent where the day before it ended. The person set these; the planner never picks a place. Saving checks the planner's rules: each day ends further along than the one before, the last at the end of the stretch; 1 walking day, up to as many as fit with none shorter than 0.5 km (`mostWalkingDaysFor`); a rest day only between two walking days. A save request is at most 512 KB, room for a 200-day trip's days (under 5 KB) and its starred places.
- `starred` is a flat list of snapshots of the places the person starred, as they were when starred (PLAN 1.7), at most 1,000 (five a night for a 200-night trip). The summary page groups them under the night whose stop is within 3 km of them, and lists the rest as "Other starred places". The page is drawn from the plan and the route alone: it never reads the places data. The server lists each day's stretch and distance from the plan (`dayOutlinesOf`) without reading the route's profile, which for a whole long-distance trail would take most of a Worker's CPU limit to parse; the browser adds each day's climb and walking time once it has the profile. `unnamedLabel` is what to call a place with no `name`, from its OSM tags, such as "National Trust campsite on Mill Lane" (`unnamedPlaceLabel` in `app/lib/place-data.ts`), or null. Without either, the app calls it by its kind and route km ("Campsite at km 42.3"). Plans saved before labels existed have no `unnamedLabel`, which reads as null.

### `plan_collaborators`

People an owner invited to edit their plan (PLAN A10c), who joined by its invite link while signed in. They edit the plan as its owner does (`PUT /api/plans/<id>`); only the owner turns the link on or off and removes people, and a collaborator can leave. At most 50 a plan. Written by joining (`POST /plans/<id>/join/<token>`, one row and its index entry), removing and leaving (posted to `/plans/<id>`). Deleting the plan deletes its rows (`ON DELETE CASCADE`). Migration: [`0011_plan_collaborators.sql`](../migrations/core/0011_plan_collaborators.sql).

| Column | Type | Meaning |
|---|---|---|
| `plan_id` | TEXT | The plan (`plans.id`). |
| `account_id` | TEXT | The collaborator's account (`session.accountId`), never an email. Never shown to anyone: the owner's "Remove" form names a collaborator by the row's `rowid`. |
| `name` | TEXT, nullable | Their display name when they joined, from the sign-in's `name`; null (shown as "Someone") if their account has none. Never an email. |
| `joined_at` | TEXT | ISO 8601 UTC. |

Primary key `(plan_id, account_id)`: someone is on a plan at most once. Index `plan_collaborators_account_joined_at (account_id, joined_at)` for "Shared with me".

### Route books

Hand-curated collections of main routes (PLAN A6), such as "England's National Trails": a title, an area, an intro and an ordered list of routes. Written only by the admin (`/admin`, behind Cloudflare Access) and the one-off starter seed. Read by `/books` and `/books/<slug>` (`app/lib/route-books.server.ts`). Migration: [`0008_route_books.sql`](../migrations/core/0008_route_books.sql).

#### `route_books`

| Column | Type | Meaning |
|---|---|---|
| `id` | INTEGER, primary key | The book's number, used by the admin. |
| `slug` | TEXT, unique | URL slug, e.g. `englands-national-trails`: `/books/<slug>`. |
| `title` | TEXT | E.g. `England's National Trails`. |
| `area` | TEXT | Free text, e.g. `England`. Empty if the book has none. |
| `intro` | TEXT | Plain text: paragraphs separated by blank lines. Shown as text, never as HTML. Empty if none. |
| `status` | TEXT | `draft` (only the admin sees it; its page is a 404) or `published`. |
| `position` | INTEGER | Order on `/books` (ascending, then by title). |
| `created_at`, `updated_at` | TEXT | ISO 8601 UTC. |
| `published_at` | TEXT or NULL | When the book was first published. NULL for a book never published. |

Index `route_books_status_position (status, position)`.

#### `route_book_routes`

A book's routes, in order. Routes are referred to by ID alone and joined at query time: there's no foreign key into `routes`, because the routes import rewrites it (PLAN 1.1, independent datasets). A route that has left the import, or is now a stage or variant rather than a main route (`kind = 'route'`), is skipped on public pages and flagged in the admin. A route OSM recreated under a new ID is followed through `route_aliases`.

| Column | Type | Meaning |
|---|---|---|
| `book_id` | INTEGER | The book (`route_books.id`; deleting the book deletes its rows). |
| `route_id` | TEXT | A `routes.id`, e.g. `osm:relation:4080347`. |
| `position` | INTEGER | 0-based order within the book. |
| `note` | TEXT or NULL | An optional short note shown under the route. |

Primary key `(book_id, route_id)`: a route is in a book at most once.

#### `route_book_slug_aliases`

Old slugs of books that have been renamed, so `/books/<old-slug>` redirects permanently to the current slug (only while the book is published).

| Column | Type | Meaning |
|---|---|---|
| `old_slug` | TEXT, primary key | A slug the book used to have. |
| `book_id` | INTEGER | The book (`route_books.id`; deleting the book deletes its aliases). Indexed. |
| `created_at` | TEXT | ISO 8601 UTC. |

#### `route_book_changes`

One row (`id = 1`) whose `version` counts every insert, update and delete on the three tables above, bumped by triggers. It's part of the page cache's data version (`app/lib/data-version.server.ts`), so any edit to a book refreshes cached pages within a minute. A counter is used rather than, say, the latest `updated_at`, because it never returns to an earlier value (deleting the newest book would). Each change writes this row once more, which counts towards D1's rows written.


### `account_preferences`

What a signed-in person has chosen on `/settings`, one row per account, written by `POST /api/preferences/settings` and read by the root loader, once, on each signed-in page load. Migrations: [`0010_account_preferences.sql`](../migrations/core/0010_account_preferences.sql), [`0012_account_settings.sql`](../migrations/core/0012_account_settings.sql) and [`0013_place_categories_in_settings.sql`](../migrations/core/0013_place_categories_in_settings.sql), which dropped A9c's `place_categories` column once the kinds of place became a setting (no account had chosen any in production).

| Column | Type | Meaning |
|---|---|---|
| `account_id` | TEXT, primary key | The shared Questionable Focus sign-in's account ID (`session.accountId`), never an email. |
| `settings` | TEXT (JSON object), default `{}` | What they chose on `/settings` (PLAN A11), e.g. `{"distanceUnits":"mi","placeCategories":["campsite","water"],"placesRadiusM":5000}`. Every key is optional; one not set falls back to the device's choice, then the default. Keys: `distanceUnits` (`km` or `mi`), `placeCategories` (the kinds of place shown along routes, as `places.category` values; unknown kinds are dropped, keeping the rest), `placesRadiusM` (1000, 2000 or 5000), `newPlanDays` (how a new plan is split: `recommended`, into each route's recommended days, or `usualDistance`), `usualDayDistanceM` (the usual distance a day, 5,000 to 60,000 m in 100 m steps), `nightPlaceCategories` (the kinds of place shown near each night in a new plan) and `hiddenRouteSections` (the route page sections switched off: `elevationProfile`, `terrain`, `stages`, `alternatives`, `places`, `linksAndData`). No setting is ever `null`, which `json_patch` would take as removing it. Each save merges in only the settings that changed (`json_patch`). Unknown keys and invalid values are dropped when written and when read. Added in migration 0012 (A10 has 0011). |
| `updated_at` | TEXT | ISO 8601 UTC. |

## places

One database for every country: `hiking-places-gb` in production, `hiking-preview-places-gb` for previews. The `-gb` in the name is historical: the UK came first, and since D5 (decision 2026-12-29) the other countries share this database, each row marked with its `country`, because D1's free plan allows only 10 databases. Places to stay and other points of interest from OpenStreetMap, written only by the places import job (`pipelines/places`). Nothing here refers to routes.

Migrations: [`migrations/places-gb/`](../migrations/places-gb/).

### `places`

| Column | Type | Notes |
|---|---|---|
| `id` | TEXT, primary key | Source-prefixed: `osm:node:<id>`, `osm:way:<id>` or `osm:relation:<id>`. Not fully stable: a place redrawn from a point to an area gets a new ID, so plans store a snapshot alongside it. |
| `source` | TEXT | `osm` for now. |
| `source_ref` | TEXT | The ID within the source, e.g. `node:678`. |
| `category` | TEXT | One of `campsite`, `bothy`, `hut`, `hostel`, `guesthouse`, `hotel`, `water`, `shop`, `pub`, `cafe`, `station`, and for the US trails `shelter` (`amenity=shelter` you can sleep in: lean-tos, not picnic or bus shelters) and `post_office`. The OSM tags behind each are in PLAN 1.5 and `pipelines/places/src/hiking_places/categories.py`. |
| `name` | TEXT, nullable | OSM `name`. Many water points and some huts have none. |
| `lat`, `lon` | REAL | WGS84 degrees, 6 decimal places. Places drawn as areas are stored at their centroid. |
| `website` | TEXT, nullable | The first of OSM `website`, `contact:website` and `url`. |
| `attributes` | TEXT (JSON object) | Other useful OSM tags, keyed by tag name: `fee`, `capacity`, `opening_hours`, `phone`, `reservation`, `backcountry` and so on. Keys are absent rather than null. |
| `imported_at` | TEXT | ISO 8601 UTC time of the import run that last changed the row. A run that finds a place unchanged doesn't rewrite it (D1 limits rows written), so this is when its data last changed, not the latest run; that's in `import_runs`. |
| `source_updated_at` | TEXT, nullable | ISO 8601 UTC time the OSM object was last edited. |
| `country` | TEXT | ISO 3166-1 alpha-2, lower case: the country whose import owns the row, e.g. `es`. An import reads, changes and deletes only its own countries' rows. Rows from before migration `0005` are `gb`. Queries don't need it: lookups are by position. |

Index `places_category_lat_lon (category, lat, lon)` serves bounding-box lookups by category:

```sql
SELECT id, category, name, lat, lon, website
FROM places
WHERE category IN ('campsite', 'hostel')
  AND lat BETWEEN 50.85 AND 50.95
  AND lon BETWEEN -0.6 AND -0.3;
```

Always pass the categories you want: the index can't help a query without them.

Index `places_us_category_lat_lon (category, lat, lon) WHERE country = 'us'` (migration `0006`) is the same for US rows only. A query that says `country = 'us'` uses it, so lookups along the US trails, whose latitudes (31–49° N) overlap Europe's, never read European rows. Each US row written also writes an entry here.

### `import_runs`

One row per import run that wrote to D1, so the `/data` page can say which extract and date the data was built from. The import job writes it as the last statement of the run's last SQL file, so a failed load leaves no row. A run that finds nothing changed still records one.

| Column | Type | Notes |
|---|---|---|
| `id` | INTEGER, primary key | |
| `dataset` | TEXT | `places`. |
| `source` | TEXT | The extract, e.g. `geofabrik:europe/united-kingdom`. |
| `source_timestamp` | TEXT, nullable | ISO 8601 UTC time the extract's OSM data runs up to (the PBF's `osmosis_replication_timestamp`). |
| `started_at`, `finished_at` | TEXT | ISO 8601 UTC. `started_at` is the `imported_at` of the rows the run changed. |
| `row_count` | INTEGER | Rows of the run's countries in `places` after the run. |
| `status` | TEXT | `succeeded`: `places` now matches the extract. `partial`: the run hit its write budget and stopped, so `places` is part way between the previous data and this extract. The next run diffs again and carries on. Failed runs and dry runs aren't recorded. |
| `pending_changes` | INTEGER | Changes the run found but left for a later run because of its write budget. `0` when `succeeded`. Added in `0004`; earlier rows have `0`. |

The `places_staging` table, which earlier runs loaded in full before swapping into `places`, was dropped in `0004` when the job switched to writing only what changed.

Latest run: `SELECT * FROM import_runs WHERE dataset = 'places' ORDER BY finished_at DESC LIMIT 1` (indexed on `(dataset, finished_at)`). The `/data` page shows the latest `succeeded` run, since that's the last extract `places` matched in full.

