-- Indexes for ordered main-route listings (`WHERE kind = 'route' ORDER BY name`) and lookups of a route's import run
-- by dataset and start timestamp (`latestImportRunForRoute`).
CREATE INDEX IF NOT EXISTS routes_kind_name ON routes (kind, name);
CREATE INDEX IF NOT EXISTS import_runs_dataset_started_at ON import_runs (dataset, started_at);
