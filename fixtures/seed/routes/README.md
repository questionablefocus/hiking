# Route seed data

The 9 pilot routes with their stages and variants, exactly as the routes import job loads them into `core.routes` and R2. The app's dev, test and preview loaders read this folder. It replaces the spike's `data-spike/output/seed/`.

Regenerate it from real OpenStreetMap and Copernicus data with the import job (downloads are cached in `~/.cache/hiking-data/`):

```sh
cd pipelines/routes
uv run routes-import --config pilot-routes.json --target seed
```

`pipelines/routes/tests/test_seed_fixture.py` checks that every row loads into the real `core.routes` schema and that every object it points to exists and matches.

```
routes.json                                    99 core.routes rows: 9 routes, 74 stages, 16 variants
r2/routes/osm-relation-<id>/geometry.geojson   the R2 object at geometry_key
r2/routes/osm-relation-<id>/profile.json       the R2 object at profile_key
r2/overview/current.json                       the browsing overview of the 9 routes (docs/schema.md, "The browsing overview")
r2/overview/routes-<hash>.json, route-lines-<hash>.geojson
```

Everything under `r2/` is laid out by its R2 key, so `geometry_key` and `profile_key` are paths relative to `r2/`.

Data © OpenStreetMap contributors (ODbL). Elevation produced using Copernicus WorldDEM-30 © DLR e.V. 2010–2014 and © Airbus Defence and Space GmbH 2014–2018, provided under COPERNICUS by the European Union and ESA. Show both attributions wherever this data appears.

## `routes.json`

An array of `core.routes` rows, one object per row, keyed by column name, with values **exactly as stored in D1**: the JSON columns (`countries`, `sac_scale_share`, `surface_share`) are JSON *text*, `roundtrip` is `0` or `1`, and missing values are `null`. Insert them as they are. Every column is described in [`docs/schema.md`](../../../docs/schema.md); in short:

| Columns | Notes |
|---|---|
| `id`, `slug`, `kind`, `parent_id`, `position` | `osm:relation:<id>`; unique URL slug; `route` / `stage` / `variant`; the route's `id` for stages and variants; 0-based order along the route (null for routes). |
| `source`, `source_ref`, `countries` | `osm`, `relation/<id>`, `'["gb"]'`. |
| `name`, `ref`, `network`, `operator`, `website`, `waymark` | OSM relation tags (`waymark` is `osmc:symbol`). |
| `distance_m`, `distance_official_m`, `ferry_m`, `piece_count`, `max_gap_m` | Walking distance on the full-resolution line (no ferries or gaps); the OSM `distance` tag in metres; data quality. |
| `ascent_m`, `descent_m`, `min_ele_m`, `max_ele_m` | Copernicus GLO-30, 3 m climb rule. |
| `roundtrip`, `sac_scale_share`, `surface_share` | Loop flag; percent of length per OSM `sac_scale` and `surface` value, e.g. `'{"hiking": 81.2, "unknown": 18.8}'`. |
| `min_lon`, `min_lat`, `max_lon`, `max_lat` | Bounding box, WGS84. |
| `geometry_key`, `profile_key` | R2 keys, e.g. `routes/osm-relation-77976/geometry.geojson`. |
| `imported_at`, `source_updated_at` | When the seed was generated; latest OSM edit to the relation, its stages or ways. |

## `geometry.geojson`

```json
{
  "type": "Feature",
  "id": "osm:relation:77976",
  "properties": { "name": "South Downs Way", "distance_m": 163600 },
  "geometry": { "type": "MultiLineString", "coordinates": [[[-1.30791, 51.06096], ...], ...] }
}
```

- `[lon, lat]` in WGS84, 5 decimal places (about 1 m), simplified with a 10 m tolerance. Simplifying shortens the line by up to about 2%, so always use `distance_m` for the distance.
- Each inner line is a **piece**: a continuous walkable stretch, in walking order from the official start. A new piece starts after a hole in the OSM data or a ferry crossing (the South West Coast Path has 15). Don't draw a line between pieces.
- Stages and variants run in their route's direction.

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

- `distances_m`: integer metres from the start, every 25 m plus one at the end of each piece. Distances run on across pieces without counting the gap, so the first sample of a piece repeats the last distance of the one before, and the last value is about `distance_m`.
- `elevations_m`: metres, 0.1 m precision, **unsmoothed**. `null` only where the DEM has no data at all for a whole piece (none in this seed).
- `piece_starts`: indexes where a new piece starts. Never count climb across one.
- `thru_hike_time_factor` (only on routes the import config gives one, and their stages and variants): how much longer than Tobler's time the route takes a thru-hiker. The Appalachian Trail's rocky tread makes it 1.25. The overview passes it on to the app's thru-hike estimate.

**Climb for any stretch** (the rule that produced `ascent_m` and `descent_m`): keep a reference height, count a rise or fall only once it reaches 3 m from the reference, then move the reference.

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
