import { DATA_VERSION_CACHE_KEY, IMPORT_VERSION_CACHE_KEY } from "~/lib/data-version.server";
import { forgetCached } from "~/lib/edge-cache.server";

/**
 * Evicts the 60-second data-version cache entry, simulating its TTL expiring so the next page request reads the
 * latest data version from D1 and R2.
 */
export async function expireDataVersionCache(): Promise<void> {
  await forgetCached(DATA_VERSION_CACHE_KEY);
}

/**
 * Evicts the 60-second import-version cache entry, simulating its TTL expiring so the next places lookup reads the
 * latest import runs from D1.
 */
export async function expireImportVersionCache(): Promise<void> {
  await forgetCached(IMPORT_VERSION_CACHE_KEY);
}
