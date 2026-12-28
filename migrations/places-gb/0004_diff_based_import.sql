-- The places import now writes only what changed since the live data (pipelines/places), within a daily write budget.
-- It no longer stages a whole run, so places_staging goes. A run that hits its budget is recorded as 'partial',
-- with the number of changes it left for the next run in pending_changes. Columns are documented in docs/schema.md.

DROP TABLE places_staging;

ALTER TABLE import_runs ADD COLUMN pending_changes INTEGER NOT NULL DEFAULT 0;
