# Hiking

**Live at:** https://hiking.questionablefocus.com

A web app for finding hiking trails and planning hikes, especially multi-day trips. Search or browse trails on a map, check how long they are and how hilly, then break a long route into daily stages with somewhere to sleep at the end of each one.

It's for anyone from occasional day hikers to experienced long-distance walkers. It covers official, named routes (for example the West Highland Way or the Pennine Way). It started with the UK, then the Caminos to Santiago and the Tour du Mont Blanc, and the USA's long trails (the Pacific Crest, Appalachian and Continental Divide Trails and the John Muir Trail), with global coverage as the long-term goal.

> Status: **active development.** Live for UK national and regional hiking routes, the Caminos to Santiago, the Tour du Mont Blanc and the USA's long trails (PCT, AT, CDT and JMT): browse and filter on the map, open a route page with stats, walking time, a linked elevation profile, stages and variants, GPX download and places along the route, plan multi-day trips and share saved plans, and explore curated route books. See [PLAN.md](./PLAN.md) for the roadmap.

## What it does

Items marked *(built)* are live. The rest are planned.

### Trail discovery
- *(built)* Browse official, waymarked hiking routes on a map, or search by route name, or by the name of one of its stages, sections or variants ("pennine edale" finds the Pennine Way, noting "matches Edale to Crowden"). The map draws every main route at once (national and international trails bold, regional ones lighter until you zoom in), and the list follows the map: national trails first, then by name, 50 at a time with "Show more". Main routes shorter than 8 km (one setting, `config/route-browsing.json`) are left out of the map, the list and search; their pages still open from a link, and stages and links of any length are listed under their route.
- *(built)* Filter by distance, total ascent, trails (national or regional) and route type (loop or linear).
- *(built)* Pointing at a route in the list (or focusing its link) picks out its line on the map, and pointing at a line picks out its list item, as on route book pages. A click on a line opens its route; on a touchscreen the first tap picks it out and a second opens it.
- *(built)* Browsing costs no database reads: the routes import writes an overview of every main route (summaries and lines simplified to 50 m) to R2, which the page fetches once per visit and filters in the browser. Moving the map sends no requests.
- Filter by difficulty, and tell point-to-point from out-and-back routes.
- *(Bonus, later)* Show which trails suit cycling or mountain biking.

### Trail details
- *(built)* A calm route page, mobile first (PLAN A11b): the route's name, three facts (distance; days, a thru-hike's months or a day walk's time; ascent), then one next step: "Plan a trip" for a multi-day route, with a small "GPX" download beside it, or "Download GPX" for a day walk. Then the elevation profile, and everything else folded away, closed, behind its title: "More about the route" (the other facts below), "Difficulty and surface", "Stages" and "Alternatives and links" (with their counts) and "Links and data" (who manages it, its website, OpenStreetMap and how fresh the data is). Places along the route stay open. On a phone the panel's first view shows the facts and "Plan a trip"; the South Downs Way's panel went from 1,832 px to 882 px. The map's credits stay on its face, as the licences require, in one or two short lines on a phone ("Sources" for "Sources and licences").
- *(built)* Total distance (and the official distance where it differs), ascent and descent, highest and lowest point.
- *(built)* An elevation profile chart linked to the map in both directions: point at the chart to see that spot on the trail, or at the trail to see it on the chart. Works with a mouse, a finger or the arrow keys (the hint saying so shows with a mouse, and is always there for screen readers).
- *(built)* A recommended number of days for multi-day routes (about 5.5 hours of walking a day, so the South Downs Way is 7 days), with the distance a day and the total walking time (Tobler's hiking function along the elevation profile). Day routes and stages show their walking time. Routes too long for that (over 40 days at 5.5 hours, the US long trails) show how long a thru-hike takes instead, in months: 7.5 hours of walking a day and a rest day a week, so the Pacific Crest Trail is about 5 months, with the Appalachian Trail slowed by a configured factor for its rocky tread (about 5½ months). The routes import works every route's time out from its profile and writes them to R2 with the browsing overview, so no page parses profiles to show them.
- *(built)* Difficulty (`sac_scale`) and surface breakdowns by share of the route's length, with the share OSM doesn't record shown as "Not recorded". A breakdown is left out when more than half of the route is unrecorded.
- *(built)* Stages and "alternatives and links" of a route, each with its own page saying which route it's part of. Sections, links and alternatives that OSM keeps as separate routes (the Capital Ring's and the London LOOP's sections, the 1066 Country Walk's links) are grouped under their main route by the routes import, so the main list shows main routes only. A stage with smaller sections inside it lists them behind a "N sections" disclosure.
- *(built)* GPX download, with the data licence notices inside, next to "Plan a trip".
- *(built)* Share-friendly route pages: server-rendered, with a description and Open Graph tags for link previews. A link-preview image is planned.

### Places along a route
- *(built)* A route opens with just the route. Choose the kinds of place you want on the settings page (campsites, bothies, huts, hostels, B&Bs, hotels, and useful stops: water, shops, pubs, cafés, stations), and how far from the route (1, 2 or 5 km), and every route shows them, listed in the order you reach them with the distance off the route, and marked on the map. The route page says what's shown ("Campsites, Water · within 2 km") with a "Change" link to settings, or offers to choose some. The list starts with the first 10, with "Show all (N)": the map shows every one. Choosing one in the list marks it on the map, and the other way round. Each place links to its website, or to OpenStreetMap when it has none. A place with no name is called by who runs it and where it is when OSM says ("National Trust campsite on Mill Lane", "Co-op shop in Lewes"), or else by its kind and route km ("Water point at km 45.4"), here, in the planner and in a saved plan's summary.
- *(built)* Along the US long trails, shelters (the Appalachian Trail's lean-tos) are places to stay too, and post offices (for mailed resupply) useful stops. Only places near the trails are loaded: places to stay, shelters and water within 5 km, shops and post offices within 20 km.
- Each kind of place is looked up on its own, only when switched on, and cached, to keep database reads low (PLAN 1.14). Lookups along a US route read only US places (they have an index of their own), and a lookup near one night's stop on a route over 200 km reads only the 50 km sections of its line around the stop, so a 4,000 km trail costs no more CPU than a short one. Kinds a route can't have (shelters and post offices off the US trails) aren't looked up.

### Multi-day planning
- *(built)* One next step at a time, on phones and desktop alike: the days and km a day first, with "Stretch and direction" and "Places near each night" folded away behind what's chosen ("Whole route, official direction"; "Campsites · within 2 km"), then the elevation profile and the days, with downloads and printing folded into "Download GPX or print". "Save and share this plan", or in the editor the save status and "Done", stays in view in a bar at the foot of the panel (a row of the panel's own layout, so it stays put when a phone's keyboard opens).
- *(built)* Split a route (or part of it, either way round) into days: set the number of days or a distance a day (each sets the other), and add rest days. A new plan starts with the route's recommended days, or, if someone has set a usual distance a day in settings, with as many days as that takes; picking another stretch plans it the same way (at that usual distance a day, or in the recommended days for that stretch), while walking it the other way keeps its days. There's no fixed limit on days: as many as fit with none shorter than 0.5 km, so a whole Pacific Crest Trail in 150 to 200 days works. You decide where each day ends; the planner never picks for you. A rest day stays put when the days are re-split.
- *(built)* Adjust by hand: drag a day's end along its profile (as far as the next day's end), or type how far to walk that day (in km or miles, as far as the end of the route leaves room for the days after it), and the later days re-split evenly. Both move in 100 m steps, and a typed distance that doesn't fit says what the limit is.
- *(built)* A day-by-day itinerary: each day is a short row ("Day 1 · 23.4 km", its climb and walking time, its night, and how many places are starred, or found, for it) that opens to where it goes, its small elevation profile, moving its end, the night's places and a rest day. A trip of more than 14 days lists its days in closed blocks of ten ("Days 11 to 20 · 284.3 km · ★ 3 starred") that open to their rows, so even a whole long trail's itinerary is short. Days and blocks open on paper. The days and nights show on the map and as bands on the route's elevation profile, each night numbered; on a trip with more days than fit (a long trail), only every 2nd, 5th, 10th… night is numbered, so the numbers never run together.
- *(built)* Places near each night: the planner starts with the kinds of place chosen for nights in settings (those its route can have), within the distance chosen for places along routes; switch kinds on or off for this plan (campsites, hostels, water, pubs and so on) and the planner lists them near each night's stop, looked up only in a 3 km window around it, and only once that day is opened: a long trip asks only for the nights someone opens, and what's been found stays for the visit. Star the ones you like; a starred place is kept with the plan as it was, and if the days change so no night is near it any more, it moves to "Other starred places" rather than being lost.
- *(built)* Export a plan as GPX (one track with the nights and starred places as waypoints, or a track for each day) and print the itinerary.
- *(built)* Planning needs an account wherever signing in is on: "Plan a trip" asks someone signed out to sign in before the planner opens, then brings them back to it (A10a). Where signing in is off (PR previews), anyone plans and saves, as before accounts.
- *(built)* Save a plan and share it by link. Anyone with the link can read it, signed in or not. The shared page is a printable summary, night by night: each day's walk, then the places starred for that night with their type, distance off the route, website, phone and OpenStreetMap link. It leads with "Copy link" and the next step ("Edit plan", or "Save a copy"), with a line saying who can see it and where it's kept in My plans, then the profile and the nights; inviting people, downloading or printing, and deleting or leaving are folded away. It's drawn from the plan alone, so it reads the same even if the places data changes: the server lists every day's stretch and distance from the plan, and each day's climb and walking time fill in once the browser has the route's profile, so even a whole long-distance trail's plan opens quickly. A plan can have up to 1,000 starred places. GPX download.
- *(built, with sign-in)* Edit a plan in place (A10b): its owner opens "Edit plan" (`/plans/:id/edit`), the planner with the plan's days and stars, and each change is saved to the same link a couple of seconds after the last one ("All changes saved"; one row written per save, at most 60 a minute). Going to another page waits for the changes to be saved, so it shows them; closing the tab sends them as it goes, and asks first only if they couldn't be saved. If the person was signed out meanwhile, signing in again in another tab lets them be saved; changes made to a plan saved elsewhere since (another tab or device) are refused rather than overwriting it. The link never changes, so it can be shared once: everyone with it sees the latest save. Anyone else can "Save a copy to My plans", which opens their own copy, at a link of its own, for editing. Where signing in is off, a saved plan is never changed, and "Edit a copy" opens the planner with the same days and stars.
- *(built, with sign-in)* Plan with others (A10c): the owner makes an "invite to edit" link on their plan's page, copies it and sends it however they like. Whoever opens it signs in (and comes back), and is asked before joining: "Join and edit" (everyone on the plan sees each other's changes) or "Save a copy to My plans instead" (a plan of their own). Collaborators edit the plan as its owner does. Only the owner can make a new link (the old one stops working), turn it off, or remove people; collaborators can leave. A plan can be shared with up to 50 people. Every plan page says plainly which it is: "Your plan", "Your copy of Test Person's plan", "Shared with you by Test Person: everyone on this plan sees your changes", or, read-only, "Test Person's plan". Names come from the sign-in (an account with no name shows as "Someone"), never emails.
- *(built, with sign-in)* Live co-editing (A10d): on a plan with others on it, everyone in its editor sees each other's changes as they're made, and who else is there ("Someone is here too: you see each other's changes as you make them"). Edits merge field by field, the last to arrive winning: the trip (its stretch and days, which depend on each other) is one field, and each starred place another, so two people starring different places at once both keep theirs. The plan is saved to its link a few seconds after the last change (at most once a second), at once from "Done" or on leaving, and when the last person leaves; each editor keeps its own changes until a save covers them, and sends them again if the room lost them. Each editor may send a burst of 40 messages, then 10 a second. A plan of the owner's alone is edited by saving as they go (A10b), which costs no live connection; if someone joins while the owner's editor is open, its next save asks them to reload and edit together.
- *(built)* Unsaved work is kept: the planner keeps a trip not yet saved in the browser (`localStorage`, per account, or for anyone where signing in is off, and per route, or per saved plan started from), so leaving it (a link, a reload, a closed tab) doesn't lose it. A draft that isn't a valid plan for the route as it is now, or is over 30 days old, is forgotten. Coming back, the planner starts from it, says so, and offers "Start afresh". It's forgotten once the trip is saved to a link of its own, which is its record from then on. If saving finds the person signed out meanwhile, "Sign in again (your trip is kept)" comes back to it.
- Save a planned trip for offline use on the trail: map, itinerary and your position on the route.

### Works on any device
- *(built)* Mobile-first and fully responsive. Distances in km or miles (heights in metres or feet), chosen on the settings page.

### Settings
- *(built)* A settings page (`/settings`, the gear icon in the header of every page) for kilometres or miles, the kinds of place shown along routes and how far from them, and what a new plan starts with (a usual distance a day, from 5 to 60 km, or each route's recommended days; and the kinds of place near each night). Signed out, settings are kept on the device; signed in, they're kept with the account too, follow the person to any device, and win over the device's. The page is the same for everyone (the page cache keeps it): signed out, the device's choices apply in the browser after the page loads; a signed-in person's pages, which the cache never keeps, are rendered with their settings from the start. A signed-in change is saved a second after the last one, or as the page closes (one row written, sending only what changed, so a page left open elsewhere never undoes it), and comes back in the one row the root loader reads on each signed-in page load. What a device had chosen before someone signs in goes with their account, unless the account has chosen otherwise. The choices are disabled until the page has loaded, so an early tap is never shown as done when it wasn't.
- *(built)* "Route pages show": a switch for each route page section (elevation profile, difficulty and surface, stages, alternatives and links, places along the route, links and data). A section switched off is hidden by CSS from an attribute on `<html>`: for a signed-in person the server renders it, from their account; otherwise a tiny script in the page's `<head>` sets it from the device before the page is drawn, so the cached page, the same for everyone, shows nobody a flash of what they hid. The route's name, its key facts and "Plan a trip" always show. Places switched off means none on that page: not listed, not looked up and not on the map.

### Route books
- *(built)* Hand-picked collections of routes for an area, to help people discover routes near home or where they're going on holiday. The header links to them by an open-book icon, named "Route books" for screen readers and in its tooltip, with the words beside it on screens 640 px wide or more (on a phone, the icon alone). `/books` lists the published books (each with its area, number of routes and total distance), and each book's page has its intro and its routes in order, with their distance, ascent, walking time or recommended days and an optional note, linked to their pages. Linked from the header of every page.
- *(built)* Each book's page is a map page, with the book in the side panel (a bottom sheet on phones) and its routes on a map fitted to them. The lines come from the browsing overview's lines file, which browsers keep for good: no database reads and no request per route. Pointing at a route in the list picks out its line on the map, and pointing at a line picks out its list item. Clicking a line opens its route; on a touchscreen, the first tap picks it out and a second tap opens it. If the lines can't load, the list still works.
- *(built)* Books refer to routes by ID, joined when a page is shown: a route that has left the routes import, or is no longer a main route, is left out. A renamed book's old address redirects to the new one.
- *(built)* An editor in the admin (`/admin/books`): create a book (a draft, seen only in the admin, until published), edit its title, slug, area and intro, publish or unpublish it, move it up or down the order `/books` lists books in, and delete it (after a confirmation tick). Its routes are listed with any the public page can't show flagged. Saving a change refreshes the cached public pages at once.
- *(built)* A book's routes in the editor: find main routes by name (the app's route search) and add them, remove them, move them up or down, and give each a short note. At most 100 routes a book.
- *(built)* A preview of any book, draft or not, exactly as its public page shows it, map and all (`/admin/books/:id/preview`), saying how many of its routes are left out.
- Three books are published: England's National Trails, the Caminos to Santiago, and London's Capital Ring and LOOP. They started as drafts seeded from `scripts/route-books/starter-books.sql`, applied once to production.

### Accounts
- *(built)* Optional sign-in with a Questionable Focus account, the same one as the other Questionable Focus apps, through the shared sign-in at `auth.questionablefocus.com`. Browsing works without signing in; making a plan needs it (see Multi-day planning). The header shows "Sign in" to a signed-out visitor, and a signed-in person's picture (or initial) with a menu: "Sign out" (of hiking) and "Sign out of all apps". "Sign in" or the account menu sits with "Route books" and the settings icon as one set of quiet header buttons (`QUIET_BUTTON_CLASS_NAME` in `app/components/button-styles.ts`): 44 px tall, no border or fill until hovered, with the site's keyboard focus ring. Signing in or out comes back to the page it started from. Where sign-in isn't set up (PR previews), no sign-in is offered.
- *(built, with sign-in)* "My plans" (`/my-plans`, in the account menu): plans saved while signed in belong to the account and are listed there, the latest saved first, with their days, route, distance and date, and separately under "Shared with me", the plans others invited them to edit, with whose they are. Share links keep working for anyone. A plan saved while signed out belongs to nobody and can't be claimed; opening someone else's plan while signed in offers "Save a copy to My plans", which copies it to your account and never moves theirs (signed out, "Sign in to save a copy" signs in and comes back to it). The owner of a plan can delete it from its page, after a confirmation tick: its link then shows "This plan was deleted, or doesn't exist" for everyone.
- *(built, with sign-in)* Settings kept with the account (see Settings), the kinds of place shown along routes among them (A9c's remembered place types, now a setting), so every route opens with them on, on any device. The root loader reads them in one row read on each signed-in page load, and a page still opens, with the defaults, if they can't be read.

### Admin
- *(built)* A private admin at `/admin` for the site's one admin, behind Cloudflare Access (sign-in with a one-time code sent by email). It holds the route books editor (`/admin/books`).

### Not in scope
- Drawing custom routes. The app only covers named, official routes.
- Booking places to stay. We link to each place's own website.

## How it's built

Everything runs on Cloudflare:

| Concern | Cloudflare product |
|---|---|
| Web app and API | Workers: React Router v8 with server-rendered pages and API routes |
| Routes, plans, route books | D1: one global `core` database |
| Places to stay and other points of interest | D1: one shared `places` database (`PLACES_GB_DB`, with a `country` column; name is historical) |
| Route geometry, elevation profiles, the browsing overview, map tiles (PMTiles) | R2 |
| Signing in | The shared Questionable Focus sign-in (`auth.questionablefocus.com`, its own repo), through its client, `@questionablefocus/auth-client` (`app/lib/auth.server.ts`). The session is an encrypted `__Host-hiking_session` cookie, checked with the auth service every 15 minutes, so no table and no database read per request |
| Admin (`/admin`, `/api/admin`): the route books editor | Cloudflare Access (one-time code by email) in front, and the Worker checks Access's token on every admin request (`workers/admin-gate.ts`) |
| Live co-editing | Durable Objects: one `PlanRoom` per shared plan being edited (`workers/plan-room.ts`), SQLite-backed as the free plan needs, though it keeps nothing in its storage. Editors connect by WebSocket (`/plans/:id/live`, checked by `workers/live-plans.ts`); the room hibernates whenever it's quiet and answers keep-alive pings without waking. D1 stays the plan's record: the room saves to it a few seconds after the last edit |
| Response caching | The Cache API (free on the Workers Free plan, unlike KV writes), including rendered pages: each page is kept under its URL, the deployed version and the data version (the latest import runs, the count of route book changes and the overview and basemap pointers; `workers/page-cache.ts`), so a repeat visit skips rendering and any import or book edit shows within a minute. Only signed-out pages: a request carrying the session cookie never reads or fills it, and a signed-in person's pages are `private, no-store` |

Data import jobs run on a schedule in GitHub Actions to start with. They may move to Cloudflare Containers and Workflows later.

Merging to `main` deploys to production. Each pull request gets its own preview deploy.

Maps use MapLibre GL JS. Styling uses Tailwind.

The basemap is switchable with the `BASEMAP` Worker variable in `wrangler.jsonc`:
- `openfreemap`: OpenFreeMap's hosted tiles. This is production's setting for now.
- `protomaps`: our own Protomaps tiles (a UK and Ireland extract, as PMTiles on R2), served by the Worker with self-hosted fonts and sprites, in Protomaps' light style with footpaths and tracks drawn darker. PR previews use it.

Adding `?basemap=openfreemap` or `?basemap=protomaps` to any page overrides the setting for the rest of the visit, to compare the two. The self-hosted basemap is the step before offline maps (PLAN A5).

Routes and places to stay are **independent datasets**, each with its own source and import job. They're combined when someone asks for them (for example "places to stay within 2 km of this route"), not linked at import time. Details and the other options considered are in [PLAN.md](./PLAN.md).

## Data sources (proposed)

| Data | Source |
|---|---|
| Trails and routes | [OpenStreetMap](https://www.openstreetmap.org) hiking route relations, from [Geofabrik](https://download.geofabrik.de/) extracts. Cross-checked against Natural England and Natural Resources Wales National Trails data (OGL). |
| Elevation | [Copernicus GLO-30 DEM](https://spacedata.copernicus.eu/collections/copernicus-digital-elevation-model) (30 m, global, free). OS Terrain 50 is being evaluated for the UK. |
| Campsites, bothies, huts, hostels, B&Bs, water, shops, pubs, transport (and along the US trails, shelters and post offices) | OpenStreetMap. The UK and Europe by country or region; the USA only within a corridor of its long trails |
| Cycling suitability | OpenStreetMap tags (`bicycle`, `mtb:scale`, `surface`, cycle route relations) |
| Basemap | OpenStreetMap-derived vector tiles: [OpenFreeMap](https://openfreemap.org/) (hosted), or our own extract of the [Protomaps](https://docs.protomaps.com/basemaps/downloads) daily build (self-hosted on R2) |

## Attribution

Map and trail data © OpenStreetMap contributors, available under the [Open Database License](https://www.openstreetmap.org/copyright). Elevation profiles produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved.

On the site, every map's attribution shows "© OpenStreetMap", the basemap's credit and a "Sources and licences" link to `/data` (on a phone, in small type, with the link shortened to "Sources"); pages without a map end with one line, "© OpenStreetMap · Elevation: Copernicus · Sources and licences" (`app/components/DataSourcesFooter.tsx`). `/data` has every source's full notice, and GPX files carry their own. Full licence details and attribution snippets are in [docs/data-sources.md](docs/data-sources.md).

## Development

### Prerequisites

- Node 24 (see `.nvmrc`) and pnpm 10 (`corepack enable` picks up the version in `package.json`).
- A GitHub token that can read the org's packages, for the shared sign-in's client (`@questionablefocus/auth-client`, a private package on GitHub Packages; `.npmrc` points pnpm at it). Once: `gh auth refresh -h github.com -s read:packages`. Then pass a fresh token to each install, inline, as `gh` tokens can expire: `NODE_AUTH_TOKEN=$(gh auth token) pnpm install` (and the same for `pnpm add`). Without it, `.npmrc` sends the placeholder `no-token`, so other pnpm commands run quietly and an install that needs the client fails with a 401 from GitHub Packages. (A bare `${NODE_AUTH_TOKEN}` made pnpm ignore the whole `.npmrc` when unset.) CI uses the workflow's own token (`.github/actions/setup`), so every job that installs needs `packages: read`.
- For deploys and remote database commands only: access to the **Questionable Focus** Cloudflare account, then `pnpm exec wrangler login`. Local development and tests need no Cloudflare login.

### Commands

| Command | What it does |
|---|---|
| `NODE_AUTH_TOKEN=$(gh auth token) pnpm install` | Install dependencies (the token reaches the shared sign-in's client on GitHub Packages; see Prerequisites) |
| `pnpm dev` | Dev server with hot reload, running in the Workers runtime (local D1, R2 and cache) |
| `pnpm lint` / `pnpm lint:fix` | Lint with [oxlint](https://oxc.rs/docs/guide/usage/linter) |
| `pnpm format` / `pnpm format:check` | Format with [oxfmt](https://oxc.rs/docs/guide/usage/formatter) |
| `pnpm typecheck` | Generate Worker and route types, then type-check |
| `pnpm test` | Build, then run the Worker tests (Vitest with `@cloudflare/vitest-plugin`) against the built Worker |
| `pnpm e2e` | Playwright tests, mobile and desktop, against a production build. The mobile layout tests (`e2e/mobile-layout.spec.ts`) also run in WebKit, as an iPhone. Run `pnpm exec playwright install chromium webkit` once first. Locally a server already on port 4173 is reused, so another checkout running its tests at the same time should set `E2E_PORT` (for example `E2E_PORT=4273 pnpm e2e`). |
| `pnpm preview` | Build and serve the production build locally |
| `pnpm db:migrate:local` | Apply D1 migrations to the local databases (also `db:migrate:preview` and `db:migrate:production`, which CI runs) |
| `pnpm db:seed:local` | Load the seed data into local D1 and R2: the routes (`fixtures/seed/routes/`: the 9 pilot routes with their stages and variants) the places within 5 km of the South Downs Way and the West Highland Way (`fixtures/seed/places/`), and locally a published test book of three of the routes (`fixtures/seed/route-books/`, `/books/test-three-national-trails`, never loaded into preview) and a made-up route as long as the Pacific Crest Trail, generated rather than committed (`scripts/lib/long-test-route.ts`, `/routes/long-test-trail/plan`, not in the browsing overview, never loaded into preview). It always points the browsing overview at the seed's 9 routes (so `pnpm e2e`, which seeds, replaces a full overview from `routes-import --target local`; re-run the import to get it back), while previews keep a real one. Unless a basemap is already loaded, it also loads a tiny Protomaps basemap (`fixtures/basemap/`: three tiles near Ditchling Beacon), so `?basemap=protomaps` works in the Playwright tests. For the real one, run `node scripts/basemap/refresh-basemap.ts local` (3.2 GB). Run it once after `db:migrate:local` so `pnpm dev` has data to show (the Worker tests and Playwright seed themselves). `db:seed:preview` loads the same routes into the PR preview resources, by hand. The import workflows normally keep those up to date. Never production. |
| `pnpm deploy:production` | Build and deploy to production by hand, tagged with the current commit. Normally CI does this. |

Code layout: `app/` is the React Router app (routes in `app/routes.ts`, `GET /api/health` in `app/routes/api.health.ts`, the route data access layer in `app/lib/routes.server.ts`, walking time and the climb rule in `app/lib/walking-time.ts`), `workers/app.ts` is the Worker entry (it sends admin requests through the gate in `workers/admin-gate.ts`, answers basemap requests itself, in `workers/basemap-tiles.ts`, and hands everything else to React Router), `migrations/<database>/` holds the D1 migrations (applied by `scripts/apply-d1-migrations.ts`), `test/` the Worker tests (each test file starts with the seed routes loaded) and `e2e/` the Playwright tests. Every map page (home, route, planner, saved plan, route book and its admin preview) uses the same frame (`app/components/map-page-layout.ts`): exactly the screen's height, so the page itself never scrolls, only the route panel's content (`app/components/RoutePanel.tsx`, a bottom sheet on phones and a side panel on desktop).

Pages: `/` (browse and search, from the browsing overview: `GET /api/overview/:file` serves its files, named by content, for browsers to keep for good), `/routes/:slug` (a route), `/routes/:slug/plan` (the trip planner; `?from=<plan id>` starts from a saved plan), `/plans/:id` (a saved plan's summary; signed in, its owner can delete it there and anyone else can save a copy, both posted to the page itself), `/plans/:id/edit` (the editor, for its owner and the people they invited; anyone else is sent to the summary), `/plans/:id/join/:token` (an invite to edit: signed out, a sign-in that comes back here; joining is posted to it), `/plans/:id/live` (a shared plan's editor's WebSocket to its room: only its owner and the people they invited, signed in, from hiking's own pages), `/my-plans` (the signed-in person's plans), `/settings` (kilometres or miles, and the places shown along routes, kept on the device or with the account), `/books` (the published route books), `/books/:slug` (a route book, with a map of its routes; drafts are 404s, and a book's old slug redirects), `/auth/sign-in?return_to=<path>`, `/auth/callback` and `/auth/sign-out` (signing in and out, see [Signing in](#signing-in)), `/admin` (the admin, see [Admin and Cloudflare Access](#admin-and-cloudflare-access)) and `/admin/books` (the route books editor: `/admin/books/:id` edits a book, `/admin/books/:id/preview` shows it as its public page would, map and all). The routes API, all cacheable for a few minutes or revalidated by ETag:

| Endpoint | Returns |
|---|---|
| `GET /api/routes?bbox=w,s,e,n&q=…&minKm=…&maxKm=…&maxAscent=…&loop=true\|false&network=national\|regional&kind=route\|stage\|variant&limit=…` | Routes matching every filter given: main routes only (and only those at least 8 km long) unless `kind` says otherwise; `q` matches the start of each word of `name`, `local_name` or `ref` (the home page's overview search also matches stage, section and variant names) |
| `GET /api/routes/:slug` | One route with its stats, its parent (and the parent's own parent, for a section inside a stage), its stages (each with its `sections`) and variants |
| `GET /api/routes/:slug/geometry` | The route line (GeoJSON) |
| `GET /api/routes/:slug/profile` | The elevation profile (heights every 25 m) |
| `GET /api/routes/:slug/gpx` | A GPX download with the licence notices |
| `GET /api/routes/:slug/places?radius=…&categories=…&near=…&from=…&to=…` | Places within `radius` metres of the route (whole metres, default `2000`, at most `5000`, or up to `20000` when `categories` are resupply only: `shop`, `post_office`), in the order you reach them, with each one's distance off the route and km along it. `categories` is a comma list (default all; the app asks for one at a time). `near` is a km mark: only places within 3 km of it along the route (a night's stop), rounded to 0.5 km. `from` and `to` limit the lookup to a stretch along the route (at most 300 km; required for routes over 1,000 km when `near` isn't given) |
| `POST /api/preferences/settings` | Keeps changed settings for the signed-in account (`{ "settings": { "distanceUnits": "km" \| "mi", "placeCategories": [...], "placesRadiusM": 1000 \| 2000 \| 5000, "newPlanDays": "recommended" \| "usualDistance", "usualDayDistanceM": 20000, "nightPlaceCategories": [...], "hiddenRouteSections": [...] } }`: only the ones that changed; the others stay as they were). Unknown settings, kinds of place and values are dropped. Only signed in, from hiking's own pages (`Origin`), with a body under 1 KB, and 30 changes a minute per account |
| `PUT /api/plans/:id` | Saves changes to a plan in place (`{ "inputs": …, "starred": …, "basedOn": "<updatedAt>" }`: the plan's days and starred places, checked as when saving, and the save they were made to) and answers its new `updatedAt`. Changes made to an earlier save (the plan was saved elsewhere meanwhile) are refused (409), as are changes past the end of the route (400). Only its owner, signed in, from hiking's own pages (`Origin`), 60 saves a minute per account. One row written and no other read: D1 checks and rewrites the plan's JSON itself, so the Worker never parses the plan saved before |
| `POST /api/plans` | Saves a trip plan and returns its link. Where signing in is on, only from a signed-in person, on hiking's own pages (`Origin`), 10 saves a minute per account; signed out, it answers 401. Where it's off, anyone, with a Turnstile token, 10 saves a minute from one IP address. The format is in [docs/schema.md](docs/schema.md#plans) |

The self-hosted Protomaps basemap (PLAN A5), read from the PMTiles archive that `basemap/current.json` in R2 names (see [the basemap refresh](#data-pipelines)):

| Endpoint | Returns |
|---|---|
| `GET /tiles/basemap.json` | TileJSON for the published build. Its tile URLs carry the build (`?v=YYYYMMDD`). Cached for an hour |
| `GET /tiles/basemap/{z}/{x}/{y}.mvt` | One vector tile, as `application/x-protobuf`, which Cloudflare Brotli- or gzip-compresses on the way out. Cached for good when `v` names the current build, otherwise for a day. 204 where the archive has no tile, 404 outside its zoom levels, and 404 for everything if no build is published (as in local development until you load one) |
| `GET /tiles/basemap/assets/…` | The style's fonts and sprites, from R2 `basemap/assets/…`. Cached for a week |

Tiles are read with ranged R2 reads through the `pmtiles` library, which keeps the archive's header and some directories in memory. Responses also go into the edge cache (Cache API), keyed by build, which works only on the custom domain, not on workers.dev previews.

Stack notes:
- React Router v8 in framework mode with server rendering. v8 is the current release of the v7 framework-mode line.
- The Cloudflare Vite plugin is kept on v1, which reads `wrangler.jsonc`. v2 needs `cloudflare.config.ts` and the new `cf` CLI, and Wrangler can't deploy its builds.
- Server code reads bindings with `import { env } from "cloudflare:workers"`. `pnpm typegen` writes their types to `worker-configuration.d.ts` (gitignored).

### Data pipelines

Import jobs are Python 3.13 packages under `pipelines/`, each its own [uv](https://docs.astral.sh/uv/) project with its own tests and schedule. The datasets are independent, so the packages share no code.

| Pipeline | Writes to | How to run | Scheduled |
|---|---|---|---|
| [`pipelines/routes`](pipelines/routes/README.md): every UK `nwn`, `rwn` and `iwn` hiking route, the D5 routes abroad: the Caminos to Santiago (Francés, Norte, Primitivo, Inglés, Portugués from Porto, Fisterra–Muxía) and the Tour du Mont Blanc, and the D6 US long trails: the Pacific Crest, Appalachian and Continental Divide Trails and the John Muir Trail | `core` D1 (`routes`, `route_aliases`, `route_slug_aliases`, `import_runs`) and R2 (`routes/osm-relation-<id>/…`, and the browsing overview under `overview/`) | `uv run routes-import --config pilot-routes.json\|international-routes.json\|us-trails.json --target local\|preview\|production\|seed` | Weekly into production: the UK on Mondays 05:17 UTC (after places, reusing its cached extract), the routes abroad on Tuesdays and the US trails on Wednesdays, 05:17 UTC; each run owns only its own countries' routes by `.github/workflows/routes-pipeline.yml`, which also posts its data quality report on the run's summary page. Run it by hand from the Actions tab or with `gh workflow run routes-pipeline.yml -f target=production` (or `preview`). |
| [`pipelines/places`](pipelines/places/README.md): the UK, plus places to stay and water in the regions of Spain, Portugal, France, Italy and Switzerland the D5 routes cross, and the places along the US long trails (places to stay, shelters and water within 5 km, resupply within 20 km) | `places` D1, shared by every country (`hiking-places-gb`, a historical name; tables `places`, `import_runs`) | `uv run places-import --country gb [--country es …] --target local\|preview\|production [--dry-run]` | Daily into production (04:17 UTC) by `.github/workflows/places-pipeline.yml`, the UK and Europe and the US trails as two jobs, each daily while its first load is catching up and weekly once it has, writing only the places that changed, within a 40,000-row D1 write budget. Preview is only imported by hand. Run it from the Actions tab ("Run workflow") or with `gh workflow run places-pipeline.yml -f target=production` (add `-f dry_run=true` to only see the diff). |
| [`scripts/basemap`](scripts/basemap/refresh-basemap.ts): the self-hosted Protomaps basemap, UK and Ireland, zoom 0–15 (TypeScript, not a uv project: it uploads through Wrangler) | R2: the PMTiles archive (`basemap/uk-<build>.pmtiles`, about 3.2 GB), the style's fonts and sprites (`basemap/assets/`) and `basemap/current.json`, which names the build to serve | `node scripts/basemap/refresh-basemap.ts production\|preview\|local [--build YYYYMMDD]` (`local` loads local development's R2). Needs the [`pmtiles` CLI](https://docs.protomaps.com/pmtiles/cli) (`brew install pmtiles`) | Manual only (`workflow_dispatch`, schedule paused while the self-hosted basemap is parked) via `.github/workflows/basemap-refresh.yml`, into preview and/or production. Run it by hand from the Actions tab, or with `gh workflow run basemap-refresh.yml -f target=preview`. |

Table definitions are in [docs/schema.md](docs/schema.md).

**The basemap refresh.** It extracts the UK and Ireland from the latest [Protomaps daily build](https://docs.protomaps.com/basemaps/downloads) with `pmtiles extract`, which reads only the byte ranges it needs from the 141 GB planet file. The archive is too big for `wrangler r2 object put` (300 MiB at most) and the R2 dashboard (300 MB), so the script uploads it in parts through a Wrangler remote binding to `ASSETS_BUCKET`. That needs only a Wrangler login, or the `CLOUDFLARE_API_TOKEN` in CI, and no separate R2 access keys. `basemap/current.json` is written last, so the Worker never sees a half-uploaded build. The previous archive is kept for rollback (point `current.json` back at it) and older ones are deleted. Steps already done are skipped, so a failed run can simply be repeated.

**Route data for previews and local development.** PR previews share the `hiking-preview-*` resources, so seeding them once serves every preview: `gh workflow run routes-pipeline.yml -f target=preview` runs the real import into `hiking-preview-core` and `hiking-preview-assets` (or run `uv run routes-import --config pilot-routes.json --target preview` in `pipelines/routes/` with your own Wrangler login). The PR preview workflow (`.github/workflows/preview.yml`) only applies D1 migrations and does not run `pnpm db:seed:preview`; run `pnpm db:seed:preview` by hand if you want to load the committed seed routes into preview. For local development, `--target local` loads the real routes into `.wrangler/state` (run `pnpm db:migrate:local` first). `--target seed` regenerates [`fixtures/seed/routes/`](fixtures/seed/routes/README.md), the committed copy the app's seed loaders and tests use.

### Deploys

**Pull requests.** CI first works out which files the PR changes, then runs only the checks those files can affect:

| Check | Runs when the PR changes |
|---|---|
| **Lint, format and typecheck** | Anything but Markdown, `docs/` and the Python files (`*.py`, `uv.lock`, `.python-version`) |
| **Worker tests** | The app (`app/`, `workers/`, `public/`, `migrations/`, `fixtures/`, `scripts/`, `package.json`, `pnpm-lock.yaml`, `.nvmrc`, `.dev.vars.example`, the Vite, React Router, TypeScript and Wrangler config), `test/`, `vitest.config.ts`, or CI itself (`ci.yml`, `.github/actions/`) |
| **End-to-end tests** | The app, `e2e/`, `playwright.config.ts`, or CI itself |

A docs-only PR runs none of them. The Playwright browsers and the pnpm store are cached between runs.

**PR previews, on request.** Add the **`preview`** label to a PR (`gh pr edit <number> --add-label preview`) to get a preview. The PR preview workflow (`.github/workflows/preview.yml`) then:
1. applies D1 migrations to the preview databases
2. deploys a [Workers Preview](https://developers.cloudflare.com/workers/previews/) named `pr-<number>` at `https://pr-<number>-hiking.questionable-focus.workers.dev`
3. comments the URL on the PR

Every later push to the PR redeploys it while the label is on. Removing the label, or closing or merging the PR, deletes the preview and says so in the same comment. The preview deploys without waiting for CI's checks. Forked and Dependabot PRs never get a preview, because they don't get the deploy token.

**Merging to `main`.** CI doesn't repeat the checks, because the PR ran them. It compares the merge with the commit production runs (from `/api/health`). If anything that can change production differs, CI applies D1 migrations to the production databases, deploys to https://hiking.questionablefocus.com and checks that `/api/health` reports the new commit. Docs, `pipelines/`, `fixtures/`, the tests (`test/`, `e2e/` and their config), helper scripts, linter/formatter config and the other workflows don't count, so a merge that only touches those deploys nothing. Comparing with production rather than the previous commit means a merge whose own run was skipped or failed still gets deployed by the next one. When `pnpm-lock.yaml` changes, CI also caches the Playwright browsers on `main`, because PR runs can only restore caches from `main` or their own branch.

PR runs are cancelled when a newer commit arrives. A production deploy that has started always finishes. If several merges land while one is deploying, only the newest waits to deploy next, and it includes the others' changes.

`/api/health` returns the status, the environment, the commit the build came from (`APP_COMMIT_SHA` in CI, otherwise `git rev-parse HEAD`) and the deployed Worker version.

**Why Workers Previews, not a separate preview Worker.** Version URLs (`--preview-alias`) run against production's bindings. Workers Previews get their own bindings from the `previews` block in `wrangler.jsonc`, so every PR preview is bound to the `hiking-preview-*` resources below. Production has `workers_dev` off (it's served only from the custom domain) and `preview_urls` on, which gives previews their workers.dev URLs.

**Preview data is shared between PRs.** All previews use the same preview databases, so a migration from one PR stays applied for every other preview, even if that PR is abandoned. Don't edit a migration once it has run on the preview databases; add a new one. To reset them, delete and recreate the `hiking-preview-*` databases, update their IDs in the `previews` block, and run `pnpm db:migrate:preview`.

### Merging

Merge a PR only when **CI result** is green. It's the last job in CI and passes when every check above passed or was skipped as not needed, and fails when any failed or was cancelled. It always reports, even on a docs-only PR. **Deploy PR preview** isn't part of the rule (it only runs on request), but a failing one still needs a look before merging. Nor are the path-filtered workflows (the pipelines' tests), which only run when their own files change; if one ran, it should be green too.

Branch protection on `main` enforces this:
- **CI result**, from GitHub Actions, must pass. The branch doesn't have to be up to date with `main`.
- No reviews are required, so agents can merge.
- Force pushes and deleting the branch are blocked.
- The rules apply to admins too, so nothing lands on `main` without a PR whose **CI result** passed.

To change them, use Settings → Branches, or `gh api repos/questionablefocus/hiking/branches/main/protection`.

### Admin and Cloudflare Access

`/admin`, everything under it and `/api/admin/*` sit behind [Cloudflare Access](https://developers.cloudflare.com/cloudflare-one/policies/access/). Access asks for the sign-in (a one-time code by email, for the one allowed address), then adds a signed token to each request. The Worker doesn't trust Access to have run: `workers/admin-gate.ts` checks that token on every admin request (its signature against the team's published keys, the application's audience tag, the issuer and expiry), because a request can reach the Worker without Access, through a workers.dev URL.
- In Cloudflare: the Zero Trust team `questionablefocus` (Free plan) has a self-hosted Access application, "Hiking admin", for `hiking.questionablefocus.com` paths `admin`, `admin.data` (React Router's data requests for `/admin`) and `api/admin`. Sessions last 24 hours, sign-in is the One-time PIN login method, and an Allow policy includes only the admin's email address (kept in Cloudflare, not in the repo). Change who can sign in under Zero Trust → Access → Applications.
- The Worker knows the application from two variables in `wrangler.jsonc`, neither secret: `ACCESS_TEAM_DOMAIN` (`questionablefocus.cloudflareaccess.com`) and `ACCESS_AUD` (the application's audience tag). While either is empty, as on PR previews, every admin request gets a 404.
- Admin pages are `Cache-Control: private, no-store`, never go into the page cache, and aren't indexed. Form posts must come from the site itself (`Origin`), since Access's cookie goes with requests from any site.
- Admin loaders and actions get the signed-in address with `requireAdmin(context)` (`app/lib/admin.server.ts`), which also refuses (404) any request the gate didn't check. New admin routes must call it.
- **Locally**, `.dev.vars` (copied from `.dev.vars.example`) sets `ADMIN_DEV_EMAIL`, which signs that address in on localhost without Access: run `pnpm dev` (or `pnpm preview`, which copies `.dev.vars` into the build) and open `/admin`. It works only on localhost, so it does nothing in a deployed Worker, and `wrangler.jsonc` keeps it empty (a Worker test checks). An older `.dev.vars` without it gets a 403 for `/admin`.
- The Worker tests sign their own Access tokens with a key pair made for each run (`vitest.config.ts`, `test/support/access-tokens.ts`).

### Cloudflare resources

All in the **Questionable Focus** account (`0ac8324553f5b1429dcffdb31b30a309`), which also holds the `questionablefocus.com` zone.

| Binding | Type | Production | PR previews |
|---|---|---|---|
| — | Worker | `hiking`, custom domain `hiking.questionablefocus.com` | Workers Previews of `hiking` |
| `CORE_DB` | D1 (`migrations/core`) | `hiking-core` | `hiking-preview-core` |
| `PLACES_GB_DB` | D1 (`migrations/places-gb`) | `hiking-places-gb` | `hiking-preview-places-gb` |
| `ASSETS_BUCKET` | R2 | `hiking-assets` | `hiking-preview-assets` |
| `PLAN_CREATIONS` | Rate limiting | 10 plan saves a minute per IP | Same |
| `PREFERENCE_CHANGES` | Rate limiting | 30 place-category changes a minute per account | Same |

`PLACES_GB_DB` holds every country's places (a `country` column says whose), not just the UK's: D1's free plan allows 10 databases per account, so the countries share one (decision 2026-12-29). The `gb` in its names is historical. The D1 databases live in Western Europe (`weur`). Add a migration with `pnpm exec wrangler d1 migrations create CORE_DB <name>` (or `PLACES_GB_DB`).

### Turnstile

Saving a trip plan while signed out (only possible where signing in is off: PR previews) is protected by [Cloudflare Turnstile](https://developers.cloudflare.com/turnstile/). A signed-in person's saves need no check: their account and its rate limit stand in for it. The widget "Hiking: saving trip plans" (managed mode) allows `hiking.questionablefocus.com` and `questionable-focus.workers.dev` (so PR previews work).
- The site key is public, in `TURNSTILE_SITE_KEY` in `wrangler.jsonc`.
- The secret is `TURNSTILE_SECRET_KEY`. It's a Worker secret for production (`wrangler secret put TURNSTILE_SECRET_KEY`) and a Preview base config secret for every PR preview (`wrangler preview base-config secret put TURNSTILE_SECRET_KEY`). It's never in the repo. To rotate it, roll the widget's secret in the dashboard and run both commands again.
- Locally (`pnpm dev`, `pnpm preview`, Playwright), copy `.dev.vars.example` to `.dev.vars` (Playwright does this for you). It holds Cloudflare's always-pass test secret, and pages served on localhost use the matching test site key. The Worker tests stand in for Turnstile entirely (`vitest.config.ts`).

### Signing in

Hiking signs people in with the shared Questionable Focus sign-in, following the auth repo's `docs/integrating-an-app.md`. The client is `@questionablefocus/auth-client`, from GitHub Packages (see [Prerequisites](#prerequisites)); hiking is registered there as the app `hiking`. Dependabot doesn't follow it: check its releases when touching sign-in. The `.npmrc`'s `no-token` default hasn't been tried with Dependabot.
- `app/lib/auth.server.ts` makes the client from `AUTH_ISSUER` (the auth service's origin, a variable) and `HIKING_CLIENT_SECRET` (a Worker secret, shared with the auth service). Without both (or with a wrong one, which is logged), sign-in is off: no "Sign in" in the header, and the `/auth/*` routes answer 503. Production signs in at `https://auth.questionablefocus.com` (`wrangler.jsonc`), and `HIKING_CLIENT_SECRET` is in `secrets.required`, so a deploy fails if it isn't set. PR previews can't sign in until the auth service has a preview deployment: their empty `AUTH_ISSUER` alone keeps sign-in off, since a preview keeps the secrets of its own earlier deployment, so it could hold a `HIKING_CLIENT_SECRET`. The full client is only imported (`import()`) where sign-in is set up, so on previews a new isolate never loads it or its OAuth library; anything else comes from its light entries, `/cookies` and `/errors`.
- The root middleware (`app/root.tsx`) reads the session for every request but API reads (the same for everyone, so they never refresh the session), puts it in `sessionContext` (`app/lib/session-context.ts`) for loaders and actions, and adds any refreshed or cleared session cookie to every response. Data is keyed on `session.accountId` only, never on email.
- **Planning needs an account:** with signing in on, the planner's loader (`requireSignInToPlan`, `app/lib/sign-in-to-plan.server.ts`) sends someone signed out to `/auth/sign-in`, as a whole-page load, to come back to the planner's own address (with any `?from=`), even when it was opened by a link in the page (a `.data` request). `POST /api/plans` answers 401 to them. Where signing in is off, neither applies.
- **Saved plans:** `plans.owner_account_id` is the account a plan was saved under (docs/schema.md). A signed-in save needs no Turnstile, only the rate limit per account; "Save a copy" shares it. Copying and deleting are refused unless posted from hiking's own pages (`Origin`; React Router also refuses another site's actions). Because owners can change and delete plans, a page showing a saved plan (its summary, or the planner's `?from=<id>`) is `public, no-cache` for browsers and names the plan and the save it shows (`updated_at`) in an internal `X-Shows-Plan` header; the page cache serves its kept copy only while that's still the plan's latest save (one row read per hit), under whatever URL it was kept, and drops it once the plan has changed or gone. A change that can't be made (signed out, not the owner, too many copies) shows a page saying why, with a way back to the plan.
- **Page cache:** `workers/page-cache.ts` skips the edge cache, both reading and keeping, for any request carrying a `__Host-hiking_session` cookie with a value (the client's `carriesSessionCookie`, which reads it as the client does), since a signed-in page sets no cookie within 15 minutes of a check. By the same rule, pages and their data for such a request are `Cache-Control: private, no-store` for browsers, and other pages say `Vary: Cookie`, so a browser doesn't show a signed-out copy it kept once someone signs in. Signed-out visitors carry no session cookie and are cached as before. A kept page is everyone's whose address differs only in a query the cache ignores (anything but the few that change the page, such as the home page's search), so its HTML never carries one visitor's query: the header's "Sign in" comes back to the page's path in the server's HTML, and the browser adds the visitor's own query once the page has hydrated (`app/components/AccountMenu.tsx`).
- "Sign out of all apps" posts to `/auth/sign-out-of-all-apps`, which signs out of hiking at once (the client's `signOutOfAllApps`), then goes to the auth service's "Sign out of all apps?" page, which comes back to the home page.
- **Locally** (`pnpm dev`, `pnpm preview`, Playwright), `.dev.vars.example` points `AUTH_ISSUER` at a fake sign-in on `http://localhost:4181` (`node e2e/fake-issuer.ts`; Playwright starts it), which signs anyone in as "Test Person" without asking. It accepts hiking's callback on any port from 4100 to 4999, so checkouts running their tests at once (`E2E_PORT`) share it. `.dev.vars` sets its client secret as `HIKING_CLIENT_SECRET`, the required secret production has. An older `.dev.vars` without these lines (or with the old `LOCAL_HIKING_CLIENT_SECRET`) runs with sign-in off, or, without `AUTH_ISSUER`, against production's sign-in, which won't send anyone back to localhost; either way the sign-in end-to-end tests fail: copy the two lines in. With them, `pnpm dev` offers "Sign in", and planning needs it: run `node e2e/fake-issuer.ts` beside `pnpm dev`, or "Plan a trip" sends you to a sign-in that isn't there. To plan without signing in, as PR previews do, keep `AUTH_ISSUER` and leave the secret empty (`HIKING_CLIENT_SECRET=`) rather than out, since wrangler warns when a required secret is missing. Safari doesn't allow `__Host-` cookies on `http://localhost`, so sign in locally with Chrome or Firefox.
- The Worker tests start the same fake in Node (`test/fake-issuer-setup.ts`) and play the browser through the sign-in (`test/support/accounts.ts`). They run with signing in on; `withSettings` or `settingsForEveryTest` (`test/support/site.ts`) with `AUTH_ISSUER: ""` runs as PR previews do.
- The end-to-end tests that plan a trip sign in as an account of each test's own (`signInAsNewAccount`, `e2e/support/accounts.ts`), so one test's remembered place types never reach another. It signs in outside the browser and hands the browser the cookies. WebKit keeps no `Secure` cookie on `http://localhost` and drops a `Cookie` header set on its requests, so for the iPhone tests Playwright sends WebKit's requests to hiking itself, with the session's cookies.

### GitHub secret

CI deploys need one repository secret, `CLOUDFLARE_API_TOKEN`. Deploy jobs fail with a clear error if it's missing. Create it as an account API token limited to the Questionable Focus account and the `questionablefocus.com` zone, with:

| Scope | Permission | Used for |
|---|---|---|
| Account | Workers Scripts: Edit | Deploys and Workers Previews |
| Account | D1: Edit | Migrations |
| Account | Workers R2 Storage: Edit | R2 bindings |
| Zone (`questionablefocus.com`) | Workers Routes: Edit | The `hiking.questionablefocus.com` custom domain |

The account ID is set in `wrangler.jsonc`, so no account ID secret is needed.

The preview deploy runs a PR's own code with this token, so anyone who can push a branch to the repo can deploy. Keep push access to trusted collaborators. Forked and Dependabot PRs never get the token, so they never get a preview, even with the `preview` label.

### Dependency updates

Dependabot (`.github/dependabot.yml`) opens weekly grouped updates for npm packages (the pnpm lockfile), GitHub Actions and the Python projects (uv) in `pipelines/places/` and `pipelines/routes/`. Dependabot alerts and security updates are enabled on the repository.
