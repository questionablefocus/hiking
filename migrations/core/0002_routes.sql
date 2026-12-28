-- core.routes: one row per route, stage or variant (PLAN 1.7, updated after the data spike).
-- Every column is described in docs/schema.md. Geometry and elevation profiles live in R2.

CREATE TABLE routes (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL CHECK (kind IN ('route', 'stage', 'variant')),
  parent_id TEXT,
  position INTEGER,
  source TEXT NOT NULL,
  source_ref TEXT NOT NULL,
  countries TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(countries)),
  name TEXT NOT NULL,
  ref TEXT,
  network TEXT,
  operator TEXT,
  website TEXT,
  waymark TEXT,
  distance_m INTEGER NOT NULL,
  distance_official_m INTEGER,
  ferry_m INTEGER NOT NULL DEFAULT 0,
  piece_count INTEGER NOT NULL,
  max_gap_m INTEGER NOT NULL DEFAULT 0,
  ascent_m INTEGER,
  descent_m INTEGER,
  min_ele_m INTEGER,
  max_ele_m INTEGER,
  roundtrip INTEGER NOT NULL DEFAULT 0 CHECK (roundtrip IN (0, 1)),
  sac_scale_share TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(sac_scale_share)),
  surface_share TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(surface_share)),
  min_lon REAL NOT NULL,
  min_lat REAL NOT NULL,
  max_lon REAL NOT NULL,
  max_lat REAL NOT NULL,
  geometry_key TEXT NOT NULL,
  profile_key TEXT NOT NULL,
  imported_at TEXT NOT NULL,
  source_updated_at TEXT,
  CHECK ((kind = 'route') = (parent_id IS NULL))
);

CREATE INDEX routes_bbox ON routes (min_lon, max_lon, min_lat, max_lat);
CREATE INDEX routes_parent ON routes (parent_id, kind, position);

-- Route name search. External content: the text lives in routes, and the triggers below keep the index in step.
CREATE VIRTUAL TABLE routes_fts USING fts5(name, ref, content = 'routes', content_rowid = 'rowid');

CREATE TRIGGER routes_fts_after_insert AFTER INSERT ON routes BEGIN
  INSERT INTO routes_fts (rowid, name, ref) VALUES (new.rowid, new.name, new.ref);
END;

CREATE TRIGGER routes_fts_after_delete AFTER DELETE ON routes BEGIN
  INSERT INTO routes_fts (routes_fts, rowid, name, ref) VALUES ('delete', old.rowid, old.name, old.ref);
END;

CREATE TRIGGER routes_fts_after_update AFTER UPDATE OF name, ref ON routes BEGIN
  INSERT INTO routes_fts (routes_fts, rowid, name, ref) VALUES ('delete', old.rowid, old.name, old.ref);
  INSERT INTO routes_fts (rowid, name, ref) VALUES (new.rowid, new.name, new.ref);
END;

-- Old route IDs that now point at another route, so links survive OSM relations being deleted and recreated.
CREATE TABLE route_aliases (
  old_id TEXT PRIMARY KEY,
  new_id TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX route_aliases_new_id ON route_aliases (new_id);
