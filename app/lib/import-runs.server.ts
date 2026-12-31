import { env } from "cloudflare:workers";

import type { ImportRun } from "./import-runs";

type Dataset = "routes" | "places";

const DATABASE_FOR_DATASET: Record<Dataset, () => D1Database> = {
  routes: () => env.CORE_DB,
  places: () => env.PLACES_GB_DB,
};

/**
 * When the dataset last changed: the finish of its latest import, complete or partial (a run that stopped at its
 * write budget still wrote some rows). Null if it hasn't been imported yet.
 */
export async function latestImportChange(dataset: Dataset): Promise<string | null> {
  const run = await DATABASE_FOR_DATASET[dataset]()
    .prepare(`SELECT finished_at AS finishedAt FROM import_runs WHERE dataset = ? ORDER BY finished_at DESC LIMIT 1`)
    .bind(dataset)
    .first<{ finishedAt: string }>();
  return run?.finishedAt ?? null;
}

/** How long a source stays current after its last run: imports run weekly, so two missed weeks. */
const CURRENT_SOURCE_DAYS = 14;

/**
 * The latest successful import from each source a dataset is currently imported from, newest first: the routes come
 * from two configs (the UK, and the routes abroad), each with its own extracts. A source not run for
 * CURRENT_SOURCE_DAYS before the dataset's latest run is a config that has been replaced. Empty if never imported.
 */
export async function currentImportRuns(dataset: Dataset): Promise<ImportRun[]> {
  const { results } = await DATABASE_FOR_DATASET[dataset]()
    .prepare(
      `SELECT source, source_timestamp AS sourceTimestamp, max(finished_at) AS finishedAt FROM import_runs
       WHERE dataset = ?1 AND status = 'succeeded'
         AND finished_at >= (SELECT strftime('%Y-%m-%dT%H:%M:%SZ', max(finished_at), '-${CURRENT_SOURCE_DAYS} days')
                             FROM import_runs WHERE dataset = ?1 AND status = 'succeeded')
       GROUP BY source ORDER BY finishedAt DESC`,
    )
    .bind(dataset)
    .all<ImportRun>();
  return results;
}

/**
 * The latest successful routes import from the config that wrote this route: the run that started when the route was
 * last imported names that config's extracts. Falls back to the latest successful routes import.
 */
export function latestImportRunForRoute(routeImportedAt: string): Promise<ImportRun | null> {
  return env.CORE_DB.prepare(
    `SELECT source, source_timestamp AS sourceTimestamp, finished_at AS finishedAt FROM import_runs
     WHERE dataset = 'routes' AND status = 'succeeded'
       AND source = coalesce(
         (SELECT source FROM import_runs WHERE dataset = 'routes' AND started_at = ?1 LIMIT 1), source)
     ORDER BY finished_at DESC LIMIT 1`,
  )
    .bind(routeImportedAt)
    .first<ImportRun>();
}
