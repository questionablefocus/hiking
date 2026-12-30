-- Places from several countries now share this database (decision 2026-12-29: D1's free plan allows 10 databases,
-- so one shared places database rather than one per country; the "places-gb" name is historical).
-- Each import diffs only the rows of its own countries. A constant default needs no rewrite of the existing rows.
-- Columns are documented in docs/schema.md.

ALTER TABLE places ADD COLUMN country TEXT NOT NULL DEFAULT 'gb';
