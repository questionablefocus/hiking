import { carriesSessionCookie } from "@questionablefocus/auth-client/cookies";

import { currentDataVersion } from "../app/lib/data-version.server";
import { SESSION_COOKIE } from "../app/lib/hiking-client-id";
import { isLatestSave, SHOWS_PLAN_HEADER } from "../app/lib/plan-pages.server";
import { SITE_ORIGIN } from "../app/site-config";
import { isAdminRequest } from "./admin-gate";

/**
 * Rendered pages kept in the edge cache (the Cache API, per data centre), so a repeat visit to a page skips server
 * rendering, and on a newly started isolate even loading the app. Only anonymous GET page requests: a signed-out page
 * renders from its URL and the Worker's settings alone (distance units live in the browser, the basemap choice in the
 * URL), so one visitor's page is everyone's.
 *
 * A request carrying a session cookie never reads or fills the cache, whether or not the session turns out to be good:
 * its page may be personal (the account menu, "My plans"), and within 15 minutes of a check a signed-in page sets no
 * cookie, so the response alone can't tell. Signed-out visitors, who carry no session cookie, are served as before.
 * What browsers may keep follows the same rule (`forBrowsers`).
 *
 * A page showing a saved plan names it and the save it shows (`SHOWS_PLAN_HEADER`), and its kept copy is served only
 * while that's still the plan's latest save, checked on every hit (one row read), since its owner can change it or
 * delete it: a change shows at once everywhere, and a deleted plan stops, under whatever URL its page was kept.
 *
 * A page is kept under its URL, the deployed version and the data version (data-version.server.ts), so a deploy, an
 * import or a basemap refresh never serves an older page: it misses and renders afresh. Off in development, where
 * code changes without a new version, and on previews (workers.dev), where the Cache API does nothing.
 */

const CACHE_NAME = "pages-v1";
const CACHE_KEY_ORIGIN = `${SITE_ORIGIN}/_internal-pages`;
/** Any page is rendered afresh at least this often, whatever changes. */
const PAGE_TTL_SECONDS = 24 * 60 * 60;
/** Not pages: the API, map tiles, React Router's manifest and its client-side data requests. */
const NOT_PAGES = /^\/(api|tiles)\/|^\/__manifest|\.data$/i;
/** The API serves the same data whoever asks, so browsers can keep it whoever is signed in. */
const API_PATH = /^\/api\//i;
const HOME_QUERY_PARAMS = ["q", "minKm", "maxKm", "maxAscent", "loop", "network"] as const;
const PLANNER_PATH = /^\/routes\/[^/]+\/plan\/?$/i;
/** A signed-in person's pages are theirs alone: browsers keep no copy, so none outlives a sign-out. */
const SIGNED_IN_CACHE_CONTROL = "private, no-store";
/**
 * The page's own Cache-Control, for browsers, kept aside while the cached copy carries the edge cache's (the Cache API
 * expires entries by Cache-Control).
 */
const PAGE_CACHE_CONTROL_HEADER = "X-Page-Cache-Control";

function isCacheablePageRequest(request: Request, env: Env): boolean {
  return (
    !import.meta.env.DEV &&
    env.PAGE_CACHE === "on" &&
    request.method === "GET" &&
    !NOT_PAGES.test(new URL(request.url).pathname) &&
    !isAdminRequest(request) &&
    !carriesSessionCookie(request, SESSION_COOKIE)
  );
}

/** Whether a rendered page can be kept for everyone: a complete HTML page, the same for any visitor. */
function isCacheablePage(response: Response): boolean {
  const cacheControl = response.headers.get("Cache-Control") ?? "";
  // Saved-plan pages send `public, no-cache` for browsers while expecting edge caching validated via SHOWS_PLAN_HEADER.
  const uncacheable = response.headers.has(SHOWS_PLAN_HEADER)
    ? /\b(private|no-store)\b/i
    : /\b(private|no-store|no-cache)\b/i;
  return (
    response.status === 200 &&
    (response.headers.get("Content-Type") ?? "").toLowerCase().startsWith("text/html") &&
    !response.headers.has("Set-Cookie") &&
    !uncacheable.test(cacheControl)
  );
}

function allowedQueryParamsFor(pathname: string): readonly string[] {
  if (pathname === "/") return ["basemap", ...HOME_QUERY_PARAMS];
  if (PLANNER_PATH.test(pathname)) return ["basemap", "from"];
  return ["basemap"];
}

/** Keeps only sorted SSR-affecting query params so UTM/tracking params and parameter ordering don't fragment the cache. */
function canonicalSearch(url: URL): string {
  const allowed = new Set(allowedQueryParamsFor(url.pathname));
  const kept = [...url.searchParams.entries()]
    .filter(([name]) => allowed.has(name))
    .toSorted(([aName, aValue], [bName, bValue]) => aName.localeCompare(bName) || aValue.localeCompare(bValue));
  return kept.length === 0 ? "" : `?${new URLSearchParams(kept).toString()}`;
}

function pageCacheKey(request: Request, deployedVersion: string, dataVersion: string): string {
  const url = new URL(request.url);
  const versions = encodeURIComponent(`${deployedVersion}|${dataVersion}`);
  return `${CACHE_KEY_ORIGIN}/${versions}/${url.host}${url.pathname}${canonicalSearch(url)}`;
}

function marked(response: Response, outcome: "hit" | "miss"): Response {
  const markedResponse = new Response(response.body, response);
  markedResponse.headers.set("X-Page-Cache", outcome);
  return markedResponse;
}

/** The copy to keep: cached by the edge for a day, with the page's own Cache-Control set aside for browsers. */
function keptCopyOf(response: Response): Response {
  const kept = new Response(response.clone().body, response);
  const pageCacheControl = response.headers.get("Cache-Control");
  if (pageCacheControl) kept.headers.set(PAGE_CACHE_CONTROL_HEADER, pageCacheControl);
  kept.headers.set("Cache-Control", `public, max-age=${PAGE_TTL_SECONDS}`);
  return kept;
}

/** A kept copy as the page was sent: with its own Cache-Control back, so browsers keep it no longer than before. */
function asServed(cached: Response): Response {
  const served = marked(cached, "hit");
  const pageCacheControl = served.headers.get(PAGE_CACHE_CONTROL_HEADER);
  served.headers.delete(PAGE_CACHE_CONTROL_HEADER);
  if (pageCacheControl) served.headers.set("Cache-Control", pageCacheControl);
  else served.headers.delete("Cache-Control");
  return served;
}

/**
 * A page or its data as sent to browsers: for a signed-in person, never kept; for anyone else, varying on the cookies,
 * so once someone signs in the browser asks again rather than showing the signed-out copy it kept. Set on the way out
 * only, so the edge cache's copies are untouched.
 */
function forBrowsers(request: Request, response: Response): Response {
  if (API_PATH.test(new URL(request.url).pathname)) return response;
  const sent = new Response(response.body, response);
  sent.headers.delete(SHOWS_PLAN_HEADER);
  if (carriesSessionCookie(request, SESSION_COOKIE)) sent.headers.set("Cache-Control", SIGNED_IN_CACHE_CONTROL);
  else sent.headers.append("Vary", "Cookie");
  return sent;
}

/** Whether a kept copy can still be served: one showing a saved plan only while it shows the plan's latest save. */
async function isStillServable(kept: Response): Promise<boolean> {
  const shownPlan = kept.headers.get(SHOWS_PLAN_HEADER);
  return shownPlan === null || (await isLatestSave(shownPlan));
}

/**
 * Serves a page: from the edge cache if it's there, or rendered (and kept, if it can be, once it's sent). If the
 * cache or the data version can't be read (a D1 or R2 failure), the page is simply rendered, as without the cache.
 */
export async function servePage(
  request: Request,
  env: Env,
  ctx: ExecutionContext,
  render: (request: Request) => Promise<Response>,
): Promise<Response> {
  return forBrowsers(request, await servePageFromTheCache(request, env, ctx, render));
}

async function servePageFromTheCache(
  request: Request,
  env: Env,
  ctx: ExecutionContext,
  render: (request: Request) => Promise<Response>,
): Promise<Response> {
  if (!isCacheablePageRequest(request, env)) return render(request);
  let cache: Cache;
  let key: string;
  try {
    cache = await caches.open(CACHE_NAME);
    key = pageCacheKey(request, env.VERSION_METADATA.id, await currentDataVersion());
    const cached = await cache.match(key);
    if (cached && (await isStillServable(cached))) return asServed(cached);
    if (cached) ctx.waitUntil(cache.delete(key));
  } catch (error) {
    console.warn("Page cache unavailable; rendering", error);
    return render(request);
  }

  const response = await render(request);
  if (!isCacheablePage(response)) return response;
  ctx.waitUntil(
    cache.put(key, keptCopyOf(response)).catch((error: unknown) => console.warn("Couldn't keep a page", error)),
  );
  return marked(response, "miss");
}
