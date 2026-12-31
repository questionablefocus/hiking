/**
 * The self-hosted Protomaps basemap (PLAN A5), served from the PMTiles archive in R2:
 *
 * - `GET /tiles/basemap.json`: TileJSON for the build currently published
 * - `GET /tiles/basemap/{z}/{x}/{y}.mvt`: one vector tile; 204 where the archive has no tile, 404 outside it
 * - `GET /tiles/basemap/assets/…`: the style's fonts and sprites (R2 `basemap/assets/…`)
 *
 * Responses are kept in the edge cache, which only works on the custom domain (not on workers.dev previews).
 */
import { BASEMAP_ASSETS_PREFIX, PROTOMAPS_ATTRIBUTION } from "../app/lib/basemap-build";
import { type PublishedBasemap, publishedBasemap } from "./basemap-archive";

/** Tile URLs from the TileJSON carry the build (`?v=`), so the tile behind one never changes. */
const IMMUTABLE_CACHE_CONTROL = "public, max-age=31536000, immutable";
/** Tile URLs without the build, and the TileJSON that names it, pick up a monthly refresh within a day. */
const UNVERSIONED_TILE_CACHE_CONTROL = "public, max-age=86400";
const TILEJSON_CACHE_CONTROL = "public, max-age=3600, stale-while-revalidate=86400";
/** Fonts and sprites change only when we move to a new basemaps-assets commit. */
const ASSET_CACHE_CONTROL = "public, max-age=604800, stale-while-revalidate=2592000";

/** Bump the version when the headers or bodies of cached responses change, so old entries are never served. */
const EDGE_CACHE_NAME = "basemap-v2";

const TILEJSON_PATH = "/tiles/basemap.json";
const TILE_PATH_PATTERN = /^\/tiles\/basemap\/(\d{1,2})\/(\d{1,7})\/(\d{1,7})\.mvt$/;
const ASSET_PATH_PREFIX = "/tiles/basemap/assets/";

type BasemapRoute =
  | { kind: "tilejson" }
  | { kind: "tile"; z: number; x: number; y: number; requestedBuild: string | null }
  | { kind: "asset"; path: string };

function matchBasemapRoute(url: URL): BasemapRoute | null {
  if (url.pathname === TILEJSON_PATH) return { kind: "tilejson" };
  const tileMatch = TILE_PATH_PATTERN.exec(url.pathname);
  if (tileMatch) {
    const [z, x, y] = tileMatch.slice(1).map(Number);
    return { kind: "tile", z, x, y, requestedBuild: url.searchParams.get("v") };
  }
  if (url.pathname.startsWith(ASSET_PATH_PREFIX))
    return { kind: "asset", path: decodedPath(url.pathname.slice(ASSET_PATH_PREFIX.length)) };
  return null;
}

/** Font stacks have spaces in their names, so asset paths arrive percent-encoded. A malformed one is left as is. */
function decodedPath(encodedPath: string): string {
  try {
    return decodeURIComponent(encodedPath);
  } catch {
    return encodedPath;
  }
}

function notFound(): Response {
  return new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
}

function withCacheControl(response: Response, cacheControl: string): Response {
  const browserResponse = new Response(response.body, response);
  browserResponse.headers.set("Cache-Control", cacheControl);
  return browserResponse;
}

/**
 * Answers from the edge cache, or builds the response and caches it if it's a 200. (Empty 204 tiles lie outside the
 * TileJSON's bounds, so MapLibre seldom asks for them, and the cache can't store a response without a body.)
 */
async function fromEdgeCache(cacheKey: string, ctx: ExecutionContext, respond: () => Promise<Response>) {
  const edgeCache = await caches.open(EDGE_CACHE_NAME);
  const cached = await edgeCache.match(cacheKey);
  if (cached) return cached;
  const response = await respond();
  if (response.status === 200) {
    ctx.waitUntil(
      edgeCache.put(cacheKey, response.clone()).catch((error: unknown) => {
        console.warn("Couldn't cache basemap response", cacheKey, error);
      }),
    );
  }
  return response;
}

async function tileJson(basemap: PublishedBasemap, origin: string): Promise<Response> {
  const header = await basemap.archive.getHeader();
  const metadata = (await basemap.archive.getMetadata()) as { vector_layers: unknown; version?: string };
  return Response.json(
    {
      tilejson: "3.0.0",
      name: "Hiking basemap",
      version: metadata.version,
      attribution: PROTOMAPS_ATTRIBUTION,
      scheme: "xyz",
      tiles: [`${origin}/tiles/basemap/{z}/{x}/{y}.mvt?v=${basemap.build.build}`],
      minzoom: header.minZoom,
      maxzoom: header.maxZoom,
      bounds: [header.minLon, header.minLat, header.maxLon, header.maxLat],
      center: [header.centerLon, header.centerLat, header.centerZoom],
      vector_layers: metadata.vector_layers,
    },
    { headers: { "Cache-Control": TILEJSON_CACHE_CONTROL } },
  );
}

function isOnTheGrid({ z, x, y }: { z: number; x: number; y: number }): boolean {
  return x < 2 ** z && y < 2 ** z;
}

/** A tile as the edge caches it: kept for good, because the cache key names the build. */
async function tile(basemap: PublishedBasemap, coordinates: { z: number; x: number; y: number }): Promise<Response> {
  const header = await basemap.archive.getHeader();
  const { z, x, y } = coordinates;
  if (z < header.minZoom || z > header.maxZoom || !isOnTheGrid(coordinates)) return notFound();
  const tileData = await basemap.archive.getZxy(z, x, y);
  if (!tileData) return new Response(null, { status: 204, headers: { "Cache-Control": IMMUTABLE_CACHE_CONTROL } });
  // Served uncompressed. Cloudflare compresses it on the way out, but only for content types on its list:
  // application/x-protobuf is, the vector tile type (application/vnd.mapbox-vector-tile) isn't.
  return new Response(tileData.data, {
    headers: { "Content-Type": "application/x-protobuf", "Cache-Control": IMMUTABLE_CACHE_CONTROL },
  });
}

function assetHeaders(object: R2Object): Headers {
  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set("Cache-Control", ASSET_CACHE_CONTROL);
  return headers;
}

async function asset(bucket: R2Bucket, assetPath: string): Promise<Response> {
  const object = await bucket.get(`${BASEMAP_ASSETS_PREFIX}${assetPath}`);
  if (!object) return notFound();
  return new Response(object.body, { headers: assetHeaders(object) });
}

async function headAsset(cacheKey: string, bucket: R2Bucket, assetPath: string): Promise<Response> {
  const edgeCache = await caches.open(EDGE_CACHE_NAME);
  const cached = await edgeCache.match(cacheKey);
  if (cached) {
    await cached.body?.cancel();
    return new Response(null, { status: cached.status, headers: cached.headers });
  }
  const object = await bucket.head(`${BASEMAP_ASSETS_PREFIX}${assetPath}`);
  if (!object) return notFound();
  const headers = assetHeaders(object);
  headers.set("Content-Length", String(object.size));
  return new Response(null, { status: 200, headers });
}

async function respondToBasemapRoute(route: BasemapRoute, url: URL, method: string, env: Env, ctx: ExecutionContext) {
  if (route.kind === "asset") {
    const cacheKey = `${url.origin}${url.pathname}`;
    if (method === "HEAD") return headAsset(cacheKey, env.ASSETS_BUCKET, route.path);
    return fromEdgeCache(cacheKey, ctx, () => asset(env.ASSETS_BUCKET, route.path));
  }

  const basemap = await publishedBasemap(env.ASSETS_BUCKET);
  if (!basemap) return notFound();
  const { build } = basemap.build;
  if (route.kind === "tilejson")
    return fromEdgeCache(`${url.origin}${TILEJSON_PATH}?build=${build}`, ctx, () => tileJson(basemap, url.origin));

  const cacheKey = `${url.origin}/tiles/basemap/${build}/${route.z}/${route.x}/${route.y}.mvt`;
  const response = await fromEdgeCache(cacheKey, ctx, () => tile(basemap, route));
  return route.requestedBuild === build || response.status === 404
    ? response
    : withCacheControl(response, UNVERSIONED_TILE_CACHE_CONTROL);
}

/** Serves basemap requests, or returns null for any other path. */
export function handleBasemapRequest(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> | null {
  const url = new URL(request.url);
  const route = matchBasemapRoute(url);
  if (!route) return null;
  if (request.method !== "GET" && request.method !== "HEAD")
    return Promise.resolve(new Response(null, { status: 405, headers: { Allow: "GET, HEAD" } }));
  return respondToBasemapRoute(route, url, request.method, env, ctx).catch((error: unknown) => {
    console.error("Basemap request failed", url.pathname, error);
    return new Response("Basemap unavailable", { status: 503, headers: { "Cache-Control": "no-store" } });
  });
}
