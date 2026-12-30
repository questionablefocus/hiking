/**
 * Rendered pages kept in the edge cache (the Cache API, per data centre), so a repeat visit to a page skips server
 * rendering, and on a cold isolate skips even loading the app. Only anonymous GET page requests: every page renders
 * from its URL and the Worker's settings alone (distance units live in the browser, the basemap choice in the URL),
 * so one visitor's page is everyone's.
 *
 * A page is cached under its URL, the deployed version and the data version (the latest routes and places import
 * runs), so a deploy or a new import never serves a stale page: it simply misses and renders afresh.
 */

const CACHE_NAME = "pages-v1";
const CACHE_KEY_ORIGIN = "https://pages.internal";
/** Any page is rendered afresh at least this often, whatever changes. */
const PAGE_TTL_SECONDS = 24 * 60 * 60;
/** How long a data centre keeps using the data version it read: a new import shows within this long. */
const DATA_VERSION_TTL_SECONDS = 60;
const DATA_VERSION_CACHE_KEY = `${CACHE_KEY_ORIGIN}/_data-version`;
/** Not pages: the API, map tiles, React Router's manifest and its client-side data requests. */
const NOT_PAGES = /^\/(api|tiles)\/|^\/__manifest|\.data$/;

export const PAGE_CACHE_HEADER = "X-Page-Cache";
/** The page's own Cache-Control, for browsers, kept aside while the cached copy has the edge cache's. */
const PAGE_CACHE_CONTROL_HEADER = "X-Page-Cache-Control";

/** Whether this request is for a page that may be served from (and kept in) the cache, if the cache is on. */
export function isCacheablePageRequest(request: Request, env: Env): boolean {
  return env.PAGE_CACHE === "on" && request.method === "GET" && !NOT_PAGES.test(new URL(request.url).pathname);
}

/** Whether a rendered page can be kept for everyone: a complete HTML page, the same for any visitor. */
function isCacheablePage(response: Response): boolean {
  const cacheControl = response.headers.get("Cache-Control") ?? "";
  return (
    response.status === 200 &&
    (response.headers.get("Content-Type") ?? "").startsWith("text/html") &&
    !response.headers.has("Set-Cookie") &&
    !/\b(private|no-store)\b/.test(cacheControl)
  );
}

async function latestImportRunId(database: D1Database): Promise<number> {
  const row = await database.prepare("SELECT max(id) AS id FROM import_runs").first<{ id: number | null }>();
  return row?.id ?? 0;
}

/** The latest routes and places import runs ("12.34"): pages change when either data set does. */
async function dataVersion(env: Env, cache: Cache): Promise<string> {
  const cached = await cache.match(DATA_VERSION_CACHE_KEY);
  if (cached) return cached.text();
  const [routes, places] = await Promise.all([latestImportRunId(env.CORE_DB), latestImportRunId(env.PLACES_GB_DB)]);
  const version = `${routes}.${places}`;
  await cache.put(
    DATA_VERSION_CACHE_KEY,
    new Response(version, { headers: { "Cache-Control": `public, max-age=${DATA_VERSION_TTL_SECONDS}` } }),
  );
  return version;
}

function pageCacheKey(request: Request, deployedVersion: string, data: string): string {
  const url = new URL(request.url);
  return `${CACHE_KEY_ORIGIN}/${deployedVersion}/${data}/${url.host}${url.pathname}${url.search}`;
}

function withCacheHeader(response: Response, outcome: "hit" | "miss"): Response {
  const marked = new Response(response.body, response);
  marked.headers.set(PAGE_CACHE_HEADER, outcome);
  return marked;
}

/** The copy to keep: cached by the edge for a day, with the page's own Cache-Control set aside for browsers. */
function keptCopyOf(response: Response): Response {
  const kept = new Response(response.clone().body, response);
  const pageCacheControl = response.headers.get("Cache-Control");
  if (pageCacheControl) kept.headers.set(PAGE_CACHE_CONTROL_HEADER, pageCacheControl);
  kept.headers.set("Cache-Control", `public, max-age=${PAGE_TTL_SECONDS}`);
  return kept;
}

/** A cached copy as the page was sent: with its own Cache-Control back, so browsers keep it no longer than before. */
function asServed(cached: Response): Response {
  const served = withCacheHeader(cached, "hit");
  const pageCacheControl = served.headers.get(PAGE_CACHE_CONTROL_HEADER);
  served.headers.delete(PAGE_CACHE_CONTROL_HEADER);
  if (pageCacheControl) served.headers.set("Cache-Control", pageCacheControl);
  else served.headers.delete("Cache-Control");
  return served;
}

/** The page from the cache, or rendered (and kept, if it can be, once it's sent). */
export async function cachedPage(
  request: Request,
  env: Env,
  ctx: ExecutionContext,
  render: (request: Request) => Promise<Response>,
): Promise<Response> {
  const cache = await caches.open(CACHE_NAME);
  const key = pageCacheKey(request, env.VERSION_METADATA?.id ?? "unversioned", await dataVersion(env, cache));
  const cached = await cache.match(key);
  if (cached) return asServed(cached);

  const response = await render(request);
  if (!isCacheablePage(response)) return response;
  ctx.waitUntil(cache.put(key, keptCopyOf(response)));
  return withCacheHeader(response, "miss");
}
