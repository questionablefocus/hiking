# Database schema

The D1 tables, by database. Migrations live in `migrations/<database>/` and are applied by `scripts/apply-d1-migrations.ts` (see the README's Deploys section). The design is in [PLAN.md](../PLAN.md) 1.7.

## places

One database per country: `places-<cc>` (`hiking-places-gb` in production, `hiking-preview-places-gb` for previews). Places to stay and other points of interest from OpenStreetMap, written only by the places import job (`pipelines/places`). Nothing here refers to routes.

Migration: [`migrations/places-gb/0002_places.sql`](../migrations/places-gb/0002_places.sql).

### `places`

| Column | Type | Notes |
|---|---|---|
| `id` | TEXT, primary key | Source-prefixed: `osm:node:<id>`, `osm:way:<id>` or `osm:relation:<id>`. Not fully stable: a place redrawn from a point to an area gets a new ID, so plans store a snapshot alongside it. |
| `source` | TEXT | `osm` for now. |
| `source_ref` | TEXT | The ID within the source, e.g. `node:678`. |
| `category` | TEXT | One of `campsite`, `bothy`, `hut`, `hostel`, `guesthouse`, `hotel`, `water`, `shop`, `pub`, `cafe`, `station`. The OSM tags behind each are in PLAN 1.5. |
| `name` | TEXT, nullable | OSM `name`. Many water points and some huts have none. |
| `lat`, `lon` | REAL | WGS84 degrees, 6 decimal places. Places drawn as areas are stored at their centroid. |
| `website` | TEXT, nullable | The first of OSM `website`, `contact:website` and `url`. |
| `attributes` | TEXT (JSON object) | Other useful OSM tags, keyed by tag name: `fee`, `capacity`, `opening_hours`, `phone`, `reservation`, `backcountry` and so on. Keys are absent rather than null. |
| `imported_at` | TEXT | ISO 8601 UTC time of the import run that last wrote the row. |
| `source_updated_at` | TEXT, nullable | ISO 8601 UTC time the OSM object was last edited. |

Index `places_category_lat_lon (category, lat, lon)` serves bounding-box lookups by category:

```sql
SELECT id, category, name, lat, lon, website
FROM places
WHERE category IN ('campsite', 'hostel')
  AND lat BETWEEN 50.85 AND 50.95
  AND lon BETWEEN -0.6 AND -0.3;
```

Always pass the categories you want: the index can't help a query without them. Distance-based ("near this route") queries are deferred until A3 (decision Q21).

### `places_staging`

Same columns as `places`, no secondary indexes. The import job fills it, then upserts into `places` and deletes rows it didn't see, so `places` is never half-empty during an import. It's empty between runs.
