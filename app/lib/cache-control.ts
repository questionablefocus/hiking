/** Route data changes at most once per import run (weekly), so browsers can reuse it for a few minutes. */
export const ROUTE_DATA_CACHE_CONTROL = "public, max-age=300, stale-while-revalidate=86400";
