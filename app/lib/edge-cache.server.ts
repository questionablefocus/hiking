import { SITE_ORIGIN } from "../site-config";

/**
 * Values kept in Cloudflare's cache in the data centre serving the request (the Cache API): free, unlike KV's
 * 1,000 writes a day on the Free plan, but per data centre and evictable, so only for things that can be worked out
 * again. Each read or write counts towards the Free plan's 50 subrequests a request, so keep them to a few.
 */

/** A named cache of our own, apart from the default one that responses from the network go into. */
const CACHE_NAME = "hiking-internal";
/** Cache keys are URLs; these never reach the network. */
const CACHE_KEY_ORIGIN = `${SITE_ORIGIN}/_internal-cache/`;

function cacheKeyRequest(key: string): Request {
  return new Request(`${CACHE_KEY_ORIGIN}${encodeURIComponent(key)}`);
}

/** The cached text for `key`, or null if this data centre doesn't have it. */
export async function readCachedText(key: string): Promise<string | null> {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(cacheKeyRequest(key));
  return cached ? cached.text() : null;
}

/** Keeps `text` under `key` for up to `ttlSeconds`. A failure only means working it out again next time. */
export async function writeCachedText(key: string, text: string, ttlSeconds: number): Promise<void> {
  const response = new Response(text, {
    headers: { "Content-Type": "application/json", "Cache-Control": `public, max-age=${ttlSeconds}` },
  });
  await writeCachedResponse(key, response);
}

/** A cached response for `key` (its body streams, never decoded), or null if this data centre doesn't have it. */
export async function readCachedResponse(key: string): Promise<Response | null> {
  const cache = await caches.open(CACHE_NAME);
  return (await cache.match(cacheKeyRequest(key))) ?? null;
}

/** Keeps a copy of `response` under `key`, for as long as its Cache-Control allows. */
export async function writeCachedResponse(key: string, response: Response): Promise<void> {
  const cache = await caches.open(CACHE_NAME);
  await cache.put(cacheKeyRequest(key), response).catch((error: unknown) => {
    console.warn(`Couldn't cache ${key}`, error);
  });
}

/** Drops what's kept under `key` in this data centre, so it's worked out again next time. */
export async function forgetCached(key: string): Promise<void> {
  const cache = await caches.open(CACHE_NAME);
  await cache.delete(cacheKeyRequest(key));
}
