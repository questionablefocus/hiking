-- The routes import now compares the live rows with its run and writes only the differences (D1's free plan
-- limits rows written per day), so it no longer needs a staging table. A run that stops at its write budget is
-- recorded as 'partial' with the number of row changes still to apply.
DROP TABLE routes_staging;

ALTER TABLE import_runs ADD COLUMN pending_changes INTEGER NOT NULL DEFAULT 0;
