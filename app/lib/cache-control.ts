/** Route data changes at most once per import run (weekly), so browsers can reuse it for a few minutes. */
export const ROUTE_DATA_CACHE_CONTROL = "public, max-age=300, stale-while-revalidate=86400";

/** Geometry, profiles and GPX are larger and change no more often, so they're revalidated by ETag after an hour. */
export const ROUTE_FILE_CACHE_CONTROL = "public, max-age=3600, stale-while-revalidate=86400";

/**
 * A saved plan can be changed or deleted by its owner, so browsers check with us before showing a copy they kept. (The
 * edge cache still keeps the page, and checks it shows the plan's latest save on every hit: workers/page-cache.ts.)
 */
export const SAVED_PLAN_CACHE_CONTROL = "public, no-cache";
