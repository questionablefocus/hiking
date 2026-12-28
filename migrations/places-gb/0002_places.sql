-- Places to stay and other points of interest for one country (PLAN.md 1.5 and 1.7).
-- Written only by the places import job (pipelines/places). Columns are documented in docs/schema.md.

CREATE TABLE places (
  id TEXT PRIMARY KEY,
  source TEXT NOT NULL,
  source_ref TEXT NOT NULL,
  category TEXT NOT NULL,
  name TEXT,
  lat REAL NOT NULL,
  lon REAL NOT NULL,
  website TEXT,
  attributes TEXT NOT NULL DEFAULT '{}',
  imported_at TEXT NOT NULL,
  source_updated_at TEXT
) STRICT;

-- Bounding-box lookups by category: WHERE category IN (...) AND lat BETWEEN ... AND lon BETWEEN ...
CREATE INDEX places_category_lat_lon ON places (category, lat, lon);

-- The import job loads each run here first, then upserts into places and deletes rows it didn't see,
-- so places is never half-empty while an import is running.
CREATE TABLE places_staging (
  id TEXT PRIMARY KEY,
  source TEXT NOT NULL,
  source_ref TEXT NOT NULL,
  category TEXT NOT NULL,
  name TEXT,
  lat REAL NOT NULL,
  lon REAL NOT NULL,
  website TEXT,
  attributes TEXT NOT NULL DEFAULT '{}',
  imported_at TEXT NOT NULL,
  source_updated_at TEXT
) STRICT;
