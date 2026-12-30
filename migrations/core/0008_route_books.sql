-- Route books (PLAN A6): hand-curated, ordered collections of main routes, written only by the admin. A book refers to
-- its routes by ID alone, joined at query time: no foreign key into routes, which the routes import rewrites, so a
-- route that has gone is skipped on public pages and flagged in the admin. Columns are documented in docs/schema.md.

CREATE TABLE route_books (
  id INTEGER PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  area TEXT NOT NULL DEFAULT '',
  intro TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
  position INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  published_at TEXT
);

CREATE INDEX route_books_status_position ON route_books (status, position);

CREATE TABLE route_book_routes (
  book_id INTEGER NOT NULL REFERENCES route_books (id) ON DELETE CASCADE,
  route_id TEXT NOT NULL,
  position INTEGER NOT NULL,
  note TEXT,
  PRIMARY KEY (book_id, route_id)
);

-- Old slugs of books that are still there under a new slug, so /books/<old-slug> can redirect.
CREATE TABLE route_book_slug_aliases (
  old_slug TEXT PRIMARY KEY,
  book_id INTEGER NOT NULL REFERENCES route_books (id) ON DELETE CASCADE,
  created_at TEXT NOT NULL
);

CREATE INDEX route_book_slug_aliases_book_id ON route_book_slug_aliases (book_id);

-- One row counting every change to a book, its routes or its slugs, bumped by the triggers below: part of the page
-- cache's data version, so any edit refreshes cached pages. A counter never returns to an earlier value, unlike
-- "how many books, and the latest edit", which deleting the newest book would undo.
CREATE TABLE route_book_changes (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  version INTEGER NOT NULL
);

INSERT INTO route_book_changes (id, version) VALUES (1, 0);

CREATE TRIGGER route_books_counted_after_insert AFTER INSERT ON route_books BEGIN
  UPDATE route_book_changes SET version = version + 1;
END;

CREATE TRIGGER route_books_counted_after_update AFTER UPDATE ON route_books BEGIN
  UPDATE route_book_changes SET version = version + 1;
END;

CREATE TRIGGER route_books_counted_after_delete AFTER DELETE ON route_books BEGIN
  UPDATE route_book_changes SET version = version + 1;
END;

CREATE TRIGGER route_book_routes_counted_after_insert AFTER INSERT ON route_book_routes BEGIN
  UPDATE route_book_changes SET version = version + 1;
END;

CREATE TRIGGER route_book_routes_counted_after_update AFTER UPDATE ON route_book_routes BEGIN
  UPDATE route_book_changes SET version = version + 1;
END;

CREATE TRIGGER route_book_routes_counted_after_delete AFTER DELETE ON route_book_routes BEGIN
  UPDATE route_book_changes SET version = version + 1;
END;

CREATE TRIGGER route_book_slug_aliases_counted_after_insert AFTER INSERT ON route_book_slug_aliases BEGIN
  UPDATE route_book_changes SET version = version + 1;
END;

CREATE TRIGGER route_book_slug_aliases_counted_after_update AFTER UPDATE ON route_book_slug_aliases BEGIN
  UPDATE route_book_changes SET version = version + 1;
END;

CREATE TRIGGER route_book_slug_aliases_counted_after_delete AFTER DELETE ON route_book_slug_aliases BEGIN
  UPDATE route_book_changes SET version = version + 1;
END;
