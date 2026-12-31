import { env } from "cloudflare:workers";

import { CURRENT_BASEMAP_BUILD_KEY } from "./basemap-build";
import { readCachedText, writeCachedText } from "./edge-cache.server";
import { latestImportChange } from "./import-runs.server";
import { OVERVIEW_POINTER_KEY } from "./route-overview.server";

/**
 * What the data behind every page was last changed by: the latest routes and places imports (their D1 rows), the
 * count of changes to route books, and the R2 pointers to the browsing overview and the basemap build, which imports and
 * basemap refreshes replace. Kept for a minute per data centre, so rendered pages kept under it
 * (workers/page-cache.ts) show new data within a minute.
 *
 * A page rendered under one version can only be newer than it, never older: the pointers are read from R2 (strongly
 * consistent) by the render itself, after this, and an import loads its rows and its run in one transaction.
 */
export const DATA_VERSION_CACHE_KEY = "data-version/v1";
export const IMPORT_VERSION_CACHE_KEY = "import-version/v1";
const DATA_VERSION_TTL_SECONDS = 60;

async function etagOf(key: string): Promise<string> {
  return (await env.ASSETS_BUCKET.head(key))?.etag ?? "none";
}

/** How many changes route books have had: triggers count every write to them (docs/schema.md). One row read. */
async function routeBookChanges(): Promise<string | null> {
  const row = await env.CORE_DB.prepare("SELECT version FROM route_book_changes").first<{ version: number }>();
  return row ? `books-${row.version}` : null;
}

/**
 * The latest routes and places import timestamps, cached for a minute per data centre so places lookups served from
 * the edge cache don't run two D1 queries on `import_runs` every time.
 */
export async function currentImportVersion(): Promise<string> {
  const cached = await readCachedText(IMPORT_VERSION_CACHE_KEY);
  if (cached) return cached;
  const [routesImport, placesImport] = await Promise.all([latestImportChange("routes"), latestImportChange("places")]);
  const version = `${routesImport ?? "no-routes-import"}/${placesImport ?? "no-places-import"}`;
  await writeCachedText(IMPORT_VERSION_CACHE_KEY, version, DATA_VERSION_TTL_SECONDS);
  return version;
}

export async function currentDataVersion(): Promise<string> {
  const cached = await readCachedText(DATA_VERSION_CACHE_KEY);
  if (cached) return cached;
  const parts = await Promise.all([
    latestImportChange("routes"),
    latestImportChange("places"),
    routeBookChanges(),
    etagOf(OVERVIEW_POINTER_KEY),
    etagOf(CURRENT_BASEMAP_BUILD_KEY),
  ]);
  const version = parts.map((part) => part ?? "none").join("|");
  await writeCachedText(DATA_VERSION_CACHE_KEY, version, DATA_VERSION_TTL_SECONDS);
  return version;
}
