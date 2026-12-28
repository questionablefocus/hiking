-- The routes import job loads each run here first, then sets aliases, deletes routes it didn't see and upserts
-- into routes in a few set-based statements (docs/schema.md). Same columns as routes, no indexes or triggers.
-- It's empty between runs.
CREATE TABLE routes_staging (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL,
  kind TEXT NOT NULL,
  parent_id TEXT,
  position INTEGER,
  source TEXT NOT NULL,
  source_ref TEXT NOT NULL,
  countries TEXT NOT NULL,
  name TEXT NOT NULL,
  ref TEXT,
  network TEXT,
  operator TEXT,
  website TEXT,
  waymark TEXT,
  distance_m INTEGER NOT NULL,
  distance_official_m INTEGER,
  ferry_m INTEGER NOT NULL,
  piece_count INTEGER NOT NULL,
  max_gap_m INTEGER NOT NULL,
  ascent_m INTEGER,
  descent_m INTEGER,
  min_ele_m INTEGER,
  max_ele_m INTEGER,
  roundtrip INTEGER NOT NULL,
  sac_scale_share TEXT NOT NULL,
  surface_share TEXT NOT NULL,
  min_lon REAL NOT NULL,
  min_lat REAL NOT NULL,
  max_lon REAL NOT NULL,
  max_lat REAL NOT NULL,
  geometry_key TEXT NOT NULL,
  profile_key TEXT NOT NULL,
  imported_at TEXT NOT NULL,
  source_updated_at TEXT
);

-- Provenance: one row per successful import run, so the app can say which extract and date the data comes from.
CREATE TABLE import_runs (
  id INTEGER PRIMARY KEY,
  dataset TEXT NOT NULL,
  source TEXT NOT NULL,
  source_timestamp TEXT,
  started_at TEXT NOT NULL,
  finished_at TEXT NOT NULL,
  row_count INTEGER NOT NULL,
  status TEXT NOT NULL
);

CREATE INDEX import_runs_dataset_finished_at ON import_runs (dataset, finished_at);
