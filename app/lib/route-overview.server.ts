import { env } from "cloudflare:workers";

import { readCachedResponse, writeCachedResponse } from "./edge-cache.server";
import type { OverviewFiles, OverviewRoute } from "./route-overview";

/** Reads the browsing overview the routes import writes to R2 (docs/schema.md, "The browsing overview"). */

export const OVERVIEW_POINTER_KEY = "overview/current.json";
/** Overview files are named by their content, so they never change: browsers and the edge keep them for good. */
const OVERVIEW_FILE_CACHE_CONTROL = "public, max-age=31536000, immutable";
const OVERVIEW_FILE =
  /^(routes-[0-9a-f]{12}\.json|route-lines-[0-9a-f]{12}\.geojson|walking-times-[0-9a-f]{12}\.json)$/;

function fileNameOf(key: unknown): string | null {
  if (typeof key !== "string" || !key.startsWith("overview/")) return null;
  const name = key.slice("overview/".length);
  return OVERVIEW_FILE.test(name) ? name : null;
}

/** The pointer's files: the browsing files the page uses, and the walking times only the server reads. */
interface OverviewPointerFiles extends OverviewFiles {
  /** Null in a pointer written before walking times were part of the overview. */
  walkingTimes: string | null;
}

function overviewFilesFrom(pointerText: string): OverviewPointerFiles | null {
  const pointer = JSON.parse(pointerText) as { routes?: unknown; lines?: unknown; walkingTimes?: unknown };
  const routes = fileNameOf(pointer.routes);
  const lines = fileNameOf(pointer.lines);
  return routes && lines ? { routes, lines, walkingTimes: fileNameOf(pointer.walkingTimes) } : null;
}

/**
 * The current overview's files, from R2's overview/current.json. Read afresh each time (it's small, and pages are
 * rendered rarely now they're cached), so a page never shows an older overview than the data version it's kept under
 * (data-version.server.ts). Null if there's no overview yet, so the page can say so rather than fail.
 */
async function currentOverviewFiles(): Promise<OverviewPointerFiles | null> {
  const object = await env.ASSETS_BUCKET.get(OVERVIEW_POINTER_KEY);
  return object ? overviewFilesFrom(await object.text()) : null;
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

/**
 * The current overview: its files and every main route's summary. Null if there isn't one yet (before the routes
 * import's first run with it), or its routes file has gone, so the page can say so rather than fail.
 */
/**
 * The routes file last read, by name: a file never changes, so it's parsed once per isolate (it's about 130 KB of
 * JSON), and what's worked out from its entries (each route's search words) lasts as long as they do.
 */
let parsedRoutes: { file: string; routes: OverviewRoute[] } | null = null;

async function overviewRoutesIn(file: string): Promise<OverviewRoute[] | null> {
  if (parsedRoutes?.file === file) return parsedRoutes.routes;
  const response = await overviewFileResponse(file);
  if (!response) return null;
  parsedRoutes = { file, routes: (await response.json()) as OverviewRoute[] };
  return parsedRoutes.routes;
}

export async function loadCurrentOverview(): Promise<{ files: OverviewFiles; routes: OverviewRoute[] } | null> {
  const files = await currentOverviewFiles();
  const routes = files ? await overviewRoutesIn(files.routes) : null;
  return files && routes ? { files: { routes: files.routes, lines: files.lines }, routes } : null;
}

/** The walking times last read, by file name: a file never changes, so it's parsed once per isolate. */
let parsedWalkingTimes: { file: string; times: Map<string, number> } | null = null;

/**
 * Every route's walking time (stages and variants too), by route id, as the routes import worked them out from
 * their profiles. Null before an overview with walking times exists, when routes show no time.
 */
export async function overviewWalkingTimes(): Promise<Map<string, number> | null> {
  const file = (await currentOverviewFiles())?.walkingTimes;
  if (!file) return null;
  if (parsedWalkingTimes?.file === file) return parsedWalkingTimes.times;
  const response = await overviewFileResponse(file);
  if (!response) return null;
  const entries = (await response.json()) as { id: string; walkingSeconds: number }[];
  parsedWalkingTimes = { file, times: new Map(entries.map((entry) => [entry.id, entry.walkingSeconds])) };
  return parsedWalkingTimes.times;
}
