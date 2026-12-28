-- One row per successful places import, so the /data page can say which extract and date the data was built from.
-- Written by the places import job (pipelines/places). Columns are documented in docs/schema.md.

CREATE TABLE import_runs (
  id INTEGER PRIMARY KEY,
  dataset TEXT NOT NULL,
  source TEXT NOT NULL,
  source_timestamp TEXT,
  started_at TEXT NOT NULL,
  finished_at TEXT NOT NULL,
  row_count INTEGER NOT NULL,
  status TEXT NOT NULL
) STRICT;

CREATE INDEX import_runs_dataset_finished_at ON import_runs (dataset, finished_at);
