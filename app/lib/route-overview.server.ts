import { env } from "cloudflare:workers";

import { readCachedResponse, readCachedText, writeCachedResponse, writeCachedText } from "./edge-cache.server";
import type { OverviewFiles, OverviewRoute } from "./route-overview";

/** Reads the browsing overview the routes import writes to R2 (docs/schema.md, "The browsing overview"). */

const POINTER_KEY = "overview/current.json";
const POINTER_CACHE_KEY = "overview-pointer/v1";
/** How long a data centre keeps using the pointer it read: a new overview shows within this long of an import. */
const POINTER_CACHE_TTL_SECONDS = 5 * 60;
/** Overview files are named by their content, so they never change. */
const OVERVIEW_FILE_CACHE_TTL_SECONDS = 7 * 24 * 60 * 60;
const OVERVIEW_FILE_CACHE_CONTROL = "public, max-age=31536000, immutable";
const OVERVIEW_FILE = /^(routes-[0-9a-f]{12}\.json|route-lines-[0-9a-f]{12}\.geojson)$/;

function fileNameOf(key: unknown): string | null {
  if (typeof key !== "string" || !key.startsWith("overview/")) return null;
  const name = key.slice("overview/".length);
  return OVERVIEW_FILE.test(name) ? name : null;
}

function overviewFilesFrom(pointerText: string): OverviewFiles | null {
  const pointer = JSON.parse(pointerText) as { routes?: unknown; lines?: unknown };
  const routes = fileNameOf(pointer.routes);
  const lines = fileNameOf(pointer.lines);
  return routes && lines ? { routes, lines } : null;
}

/**
 * The current overview's files: from this data centre's cache, or from R2's overview/current.json. Null if there's
 * no overview yet (before the routes import's first run with it), so the page can say so rather than fail.
 */
export async function currentOverviewFiles(): Promise<OverviewFiles | null> {
  const cached = await readCachedText(POINTER_CACHE_KEY);
  if (cached) return overviewFilesFrom(cached);
  const object = await env.ASSETS_BUCKET.get(POINTER_KEY);
  if (!object) return null;
  const pointerText = await object.text();
  await writeCachedText(POINTER_CACHE_KEY, pointerText, POINTER_CACHE_TTL_SECONDS);
  return overviewFilesFrom(pointerText);
}

/** An overview file's text, from this data centre's cache or R2. Null if the name isn't one, or it's gone. */
export async function readOverviewFile(name: string): Promise<string | null> {
  if (!OVERVIEW_FILE.test(name)) return null;
  const cacheKey = `overview-file/${name}`;
  const cached = await readCachedText(cacheKey);
  if (cached) return cached;
  const object = await env.ASSETS_BUCKET.get(`overview/${name}`);
  if (!object) return null;
  const text = await object.text();
  await writeCachedText(cacheKey, text, OVERVIEW_FILE_CACHE_TTL_SECONDS);
  return text;
}

/**
 * An overview file as a response, streamed from this data centre's cache or R2 without being decoded (the lines
 * file is about 2 MB). Browsers keep it for good: its name changes whenever its content does. Null if there's no
 * such file.
 */
export async function overviewFileResponse(name: string): Promise<Response | null> {
  if (!OVERVIEW_FILE.test(name)) return null;
  const cacheKey = `overview-response/${name}`;
  const cached = await readCachedResponse(cacheKey);
  if (cached) return new Response(cached.body, { headers: overviewFileHeaders(name) });
  const object = await env.ASSETS_BUCKET.get(`overview/${name}`);
  if (!object) return null;
  const response = new Response(object.body, { headers: overviewFileHeaders(name) });
  await writeCachedResponse(cacheKey, response.clone());
  return response;
}

function overviewFileHeaders(name: string): HeadersInit {
  return {
    "Content-Type": name.endsWith(".geojson") ? "application/geo+json" : "application/json",
    "Cache-Control": OVERVIEW_FILE_CACHE_CONTROL,
  };
}

/** Every main route's summary, from the current overview. */
export async function readOverviewRoutes(files: OverviewFiles): Promise<OverviewRoute[]> {
  const text = await readOverviewFile(files.routes);
  return text ? (JSON.parse(text) as OverviewRoute[]) : [];
}
