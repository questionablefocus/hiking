-- Routes now show a display name (the config's common English name, OSM's name:en, or its name), and keep OSM's
-- name in the local language as local_name when it differs, e.g. "Camino Francés" over "Camiño Francés". Search
-- finds either, so the name index gains local_name. Columns are documented in docs/schema.md.

ALTER TABLE routes ADD COLUMN local_name TEXT;

DROP TRIGGER routes_fts_after_insert;
DROP TRIGGER routes_fts_after_delete;
DROP TRIGGER routes_fts_after_update;
DROP TABLE routes_fts;

CREATE VIRTUAL TABLE routes_fts USING fts5(name, local_name, ref, content = 'routes', content_rowid = 'rowid');

CREATE TRIGGER routes_fts_after_insert AFTER INSERT ON routes BEGIN
  INSERT INTO routes_fts (rowid, name, local_name, ref) VALUES (new.rowid, new.name, new.local_name, new.ref);
END;

CREATE TRIGGER routes_fts_after_delete AFTER DELETE ON routes BEGIN
  INSERT INTO routes_fts (routes_fts, rowid, name, local_name, ref)
  VALUES ('delete', old.rowid, old.name, old.local_name, old.ref);
END;

CREATE TRIGGER routes_fts_after_update AFTER UPDATE OF name, local_name, ref ON routes BEGIN
  INSERT INTO routes_fts (routes_fts, rowid, name, local_name, ref)
  VALUES ('delete', old.rowid, old.name, old.local_name, old.ref);
  INSERT INTO routes_fts (rowid, name, local_name, ref) VALUES (new.rowid, new.name, new.local_name, new.ref);
END;

INSERT INTO routes_fts (routes_fts) VALUES ('rebuild');
