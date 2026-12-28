# Hiking

**Live at:** https://hiking.questionablefocus.com (not deployed yet)

A web app for finding hiking trails and planning hikes, especially multi-day trips. Search or browse trails on a map, check how long they are and how hilly, then break a long route into daily stages with somewhere to sleep at the end of each one.

It's for anyone from occasional day hikers to experienced long-distance walkers. It covers official, named routes (for example the West Highland Way or the Pennine Way). It starts with the UK, with global coverage as the long-term goal.

> Status: **planning**. Nothing is built yet. See [PLAN.md](./PLAN.md) for the roadmap and open questions.

## What it does

### Trail discovery
- Browse official, waymarked hiking routes on a map, or search by route name.
- Filter by distance, total ascent, difficulty and route type (loop, point-to-point, out-and-back).
- *(Bonus, later)* Show which trails suit cycling or mountain biking.

### Trail details
- Total distance, ascent and descent, highest and lowest point.
- An elevation profile chart linked to the map (hover the chart to see that point on the trail).
- Estimated walking time, worked out from distance and climb.
- Difficulty and surface information where the source data has it.
- GPX download.

### Multi-day planning
- Split a long route into daily stages, either automatically (from a target distance or time per day, adjustable for each day, with rest days) or by hand.
- Show campsites, huts, shelters, hostels and other places to stay near the route, and pick one for each night.
- A day-by-day itinerary: distance, climb, estimated time and where you're sleeping.
- Share a plan by link and export it as GPX with the overnight stops as waypoints.
- Save a planned trip for offline use on the trail: map, itinerary and your position on the route.

### Works on any device
- Mobile-first and fully responsive. Distances in km or miles.

### Planned later
- **Route books:** hand-picked collections of routes for an area, to help people discover routes near home or where they're going on holiday.
- Accounts and saved plans.

### Not in scope
- Drawing custom routes. The app only covers named, official routes.
- Booking places to stay. We link to each place's own website.

## How it's built (proposed)

Everything runs on Cloudflare:

| Concern | Cloudflare product |
|---|---|
| Web app and API | Workers: React Router v7 with server-rendered pages and API routes |
| Routes, plans, route books | D1: one global `core` database |
| Places to stay and other points of interest | D1: one database per country |
| Route geometry, elevation profiles, map tiles (PMTiles) | R2 |
| Admin tool (route books) | Cloudflare Access |
| Response caching and share links | KV and the Cache API |

Data import jobs run on a schedule in GitHub Actions to start with. They may move to Cloudflare Containers and Workflows later.

Merging to `main` deploys to production. Each pull request gets its own preview deploy.

Maps use MapLibre GL JS. Styling uses Tailwind.

Routes and places to stay are **independent datasets**, each with its own source and import job. They're combined when someone asks for them (for example "places to stay within 2 km of this route"), not linked at import time. Details and the other options considered are in [PLAN.md](./PLAN.md).

## Data sources (proposed)

| Data | Source |
|---|---|
| Trails and routes | [OpenStreetMap](https://www.openstreetmap.org) hiking route relations, from [Geofabrik](https://download.geofabrik.de/) extracts. Cross-checked against Natural England and Natural Resources Wales National Trails data (OGL). |
| Elevation | [Copernicus GLO-30 DEM](https://spacedata.copernicus.eu/collections/copernicus-digital-elevation-model) (30 m, global, free). OS Terrain 50 is being evaluated for the UK. |
| Campsites, bothies, huts, hostels, B&Bs, water, shops, pubs, transport | OpenStreetMap |
| Cycling suitability | OpenStreetMap tags (`bicycle`, `mtb:scale`, `surface`, cycle route relations) |
| Basemap | OpenStreetMap-derived vector tiles |

## Attribution

Map and trail data © OpenStreetMap contributors, available under the [Open Database License](https://www.openstreetmap.org/copyright). Elevation profiles produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved.

Full licence details and attribution snippets are in [docs/data-sources.md](docs/data-sources.md).

## Development

To be written once the project skeleton exists.
