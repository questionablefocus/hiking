import { env } from "cloudflare:workers";

import type { ImportRun } from "./import-runs";

type Dataset = "routes" | "places";

const DATABASE_FOR_DATASET: Record<Dataset, () => D1Database> = {
  routes: () => env.CORE_DB,
  places: () => env.PLACES_GB_DB,
};

/** The latest successful import of a dataset, or null if it hasn't been imported yet. */
export function latestImportRun(dataset: Dataset): Promise<ImportRun | null> {
  return DATABASE_FOR_DATASET[dataset]()
    .prepare(
      `SELECT source, source_timestamp AS sourceTimestamp, finished_at AS finishedAt FROM import_runs
       WHERE dataset = ? AND status = 'succeeded' ORDER BY finished_at DESC LIMIT 1`,
    )
    .bind(dataset)
    .first<ImportRun>();
}
