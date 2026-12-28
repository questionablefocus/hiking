# Seed data for the app track

Realistic data for the 9 pilot routes, for building the web app before the import jobs (D1, D2) exist. It's produced by the Phase 0 data spike (`uv run spike seed` in `data-spike/`) from real OpenStreetMap and Copernicus data. `tests/test_seed_format.py` checks these files match the format below.

```
seed/
  routes.json                                    rows for the core.routes table (9 routes)
  places-sample.json                             rows for the places-gb.places table (within 2 km of 2 routes)
  r2/routes/osm-relation-<id>/geometry.geojson   R2 object: simplified route line
  r2/routes/osm-relation-<id>/profile.json       R2 object: elevation profile every 25 m
```

Everything under `r2/` is laid out by its R2 object key, so the folder can be uploaded as it is: `geometry_key` and `profile_key` in `routes.json` are paths relative to `r2/`.

Data © OpenStreetMap contributors (ODbL). Elevation from the Copernicus DEM GLO-30 (© DLR e.V. 2010–2014 and © Airbus Defence and Space GmbH 2014–2018, provided under COPERNICUS by the European Union and ESA). Show both attributions wherever this data appears.

## `routes.json`

An array with one object per pilot route. Fields follow `core.routes` in PLAN 1.7, in snake_case, with the bounding box as four columns.

| Field | Type | Meaning |
|---|---|---|
| `id` | string | Stable, source-prefixed ID: `osm:relation:<relation id>`. |
| `source` | string | `osm`. |
| `source_ref` | string | Object in the source: `relation/<id>`. |
| `slug` | string | URL slug, e.g. `south-downs-way`. **Proposed addition** to PLAN 1.7 (see FINDINGS.md). |
| `countries` | string[] | ISO 3166-1 alpha-2 codes, lower case. All `["gb"]` here. |
| `name`, `ref`, `network`, `operator`, `website` | string or null | From the OSM relation tags. `network` is `nwn` / `rwn` / `lwn` / `iwn`. |
| `waymark` | string or null | The OSM `osmc:symbol` tag, e.g. `black:brown:white_circle`. |
| `distance_m` | integer | Walking distance in metres along the full-resolution line. Gaps in the data and ferry crossings are not counted. |
| `ascent_m`, `descent_m` | integer | Total climb in metres: Copernicus GLO-30 heights every 25 m, counting only rises and falls of 3 m or more (see the profile section). |
| `min_ele_m`, `max_ele_m` | integer | Lowest and highest point, metres above sea level. |
| `roundtrip` | boolean | True for loops (OSM `roundtrip=yes`). |
| `sac_scale_max` | string or null | Hardest OSM `sac_scale` on any way of the route. Easily skewed by one mistagged way (see FINDINGS.md). |
| `min_lon`, `min_lat`, `max_lon`, `max_lat` | number | Bounding box in WGS84 degrees. |
| `parent_id` | string or null | For stage sub-relations, the parent route's `id`. Null for all rows here. |
| `geometry_key`, `profile_key` | string | R2 object keys, e.g. `routes/osm-relation-77976/geometry.geojson`. |
| `imported_at` | string | ISO 8601 UTC time the row was produced. |
| `source_updated_at` | string | ISO 8601 UTC time of the latest edit to the relation, its stages or its ways. |

## `geometry.geojson`

A single GeoJSON `Feature`:

```json
{
  "type": "Feature",
  "id": "osm:relation:77976",
  "properties": { "name": "South Downs Way", "distance_m": 163600 },
  "geometry": { "type": "MultiLineString", "coordinates": [[[-1.30791, 51.06096], ...], ...] }
}
```

- Coordinates are `[lon, lat]` in WGS84, rounded to 5 decimal places (about 1 m).
- Simplified with a 10 m tolerance (Douglas–Peucker in British National Grid metres). That cuts the vertices by about 85% and shortens the line by 0.4–1.7%, so always use `distance_m` for the distance, never the length of this line.
- Each inner line is a **piece**: a continuous walkable stretch, in walking order from the official start. Most routes have one piece. A new piece starts after a hole in the OSM data or a ferry crossing (the South West Coast Path has 15 pieces because of its ferries). Don't draw a line between pieces.

## `profile.json`

```json
{
  "route_id": "osm:relation:77976",
  "dem": "copernicus_glo30",
  "ascent_method": "hysteresis, 3 m threshold",
  "distances_m": [0, 25, 50, ...],
  "elevations_m": [38.9, 37.4, 37.1, ...],
  "piece_starts": [6510]
}
```

- `distances_m`: integer metres along the route from the start, one per sample. Samples are every 25 m, plus one at the very end of each piece. Distances run on from one piece to the next without counting the gap, so the first sample of a piece repeats the last distance of the one before, and the last value is about `distance_m`. The values never decrease.
- `elevations_m`: height in metres (0.1 m precision) at each sample, from Copernicus GLO-30 with bilinear interpolation. **Not smoothed**: smooth it for display if you like, but compute climb with the method below.
- `piece_starts`: indexes into the arrays where a new piece starts (after a gap or ferry). Don't count climb across these.
- Same length for `distances_m` and `elevations_m`.

**Computing climb** (for a stage or any stretch of the route): walk the samples, keep a reference height, and count a rise or fall only once it reaches 3 m from the reference, then move the reference. This is what produced `ascent_m` and `descent_m`, so stage totals add up to roughly the route totals.

```ts
function climb(elevations: number[], thresholdM = 3): { ascentM: number; descentM: number } {
  let ascentM = 0, descentM = 0, reference = elevations[0];
  for (const height of elevations.slice(1)) {
    const change = height - reference;
    if (change >= thresholdM) { ascentM += change; reference = height; }
    else if (change <= -thresholdM) { descentM -= change; reference = height; }
  }
  return { ascentM, descentM };
}
```

## `places-sample.json`

An array of rows for `places-<cc>.places` (PLAN 1.7): every place in any PLAN 1.5 category within 2 km of the South Downs Way or the West Highland Way.

| Field | Type | Meaning |
|---|---|---|
| `id` | string | `osm:node:<id>`, `osm:way:<id>` or `osm:relation:<id>`. |
| `source`, `source_ref` | string | `osm`, and `node:<id>` / `way:<id>` / `relation:<id>`. |
| `category` | string | One of `campsite`, `bothy`, `hut`, `hostel`, `guesthouse`, `hotel`, `water`, `shop`, `pub`, `cafe`, `station`, `bus_stop`. |
| `name` | string or null | OSM `name`. About 1 in 6 places to stay in the sample have no name (1 in 5 across the UK). |
| `lat`, `lon` | number | WGS84, 6 decimal places. For areas (a campsite drawn as a field) this is the centroid. |
| `attributes` | object | Selected OSM tags, only where present: `website`, `url`, `contact:website`, `phone`, `contact:phone`, `email`, `fee`, `capacity`, `opening_hours`, `operator`, `stars`, `rooms`, `beds`, `access`, `backpacker`, `tents`, `caravans`, `drinking_water`, `toilets`, `shower`, `addr:street`, `addr:city`, `addr:postcode`, `description`. |
| `imported_at` | string | ISO 8601 UTC. |
| `source_updated_at` | string | ISO 8601 UTC time of the last edit to the OSM object. |

The places don't say which route they're near. That's on purpose: routes and places are independent datasets (PLAN 1.1), so the app works out "near this route" at query time.
