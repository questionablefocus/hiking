/** Shared helper for recording rows in `import_runs` in Worker tests. */

export interface ImportRunInput {
  dataset: "routes" | "places";
  source?: string;
  sourceTimestamp?: string | null;
  startedAt?: string;
  finishedAt: string;
  rowCount?: number;
  status?: "succeeded" | "partial" | "failed";
}

export async function recordImportRun(database: D1Database, run: ImportRunInput): Promise<void> {
  await database
    .prepare(
      `INSERT INTO import_runs (dataset, source, source_timestamp, started_at, finished_at, row_count, status)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      run.dataset,
      run.source ?? "geofabrik:europe/united-kingdom",
      run.sourceTimestamp ?? null,
      run.startedAt ?? run.finishedAt,
      run.finishedAt,
      run.rowCount ?? 99,
      run.status ?? "succeeded",
    )
    .run();
}
