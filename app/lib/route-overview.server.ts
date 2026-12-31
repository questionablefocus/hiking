import { env, waitUntil } from "cloudflare:workers";

import { readCachedResponse, writeCachedResponse } from "./edge-cache.server";
import type { OverviewFiles, OverviewRoute } from "./route-overview";

/** Reads the browsing overview the routes import writes to R2 (docs/schema.md, "The browsing overview"). */

export const OVERVIEW_POINTER_KEY = "overview/current.json";
/** Overview files are named by their content, so they never change: browsers and the edge keep them for good. */
const OVERVIEW_FILE_CACHE_CONTROL = "public, max-age=31536000, immutable";
const PUBLIC_OVERVIEW_FILE = /^(routes-[0-9a-f]{12}\.json|route-lines-[0-9a-f]{12}\.geojson)$/;
const WALKING_TIMES_FILE = /^walking-times-[0-9a-f]{12}\.json$/;

function fileNameOf(key: unknown, pattern: RegExp): string | null {
  if (typeof key !== "string" || !key.startsWith("overview/")) return null;
  const name = key.slice("overview/".length);
  return pattern.test(name) ? name : null;
}

/** The pointer's files: the browsing files the page uses, and the walking times only the server reads. */
interface OverviewPointerFiles extends OverviewFiles {
  /** Null in a pointer written before walking times were part of the overview. */
  walkingTimes: string | null;
}

function overviewFilesFrom(pointerText: string): OverviewPointerFiles | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(pointerText);
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null;
  const pointer = parsed as { routes?: unknown; lines?: unknown; walkingTimes?: unknown };
  const routes = fileNameOf(pointer.routes, PUBLIC_OVERVIEW_FILE);
  const lines = fileNameOf(pointer.lines, PUBLIC_OVERVIEW_FILE);
  return routes && lines ? { routes, lines, walkingTimes: fileNameOf(pointer.walkingTimes, WALKING_TIMES_FILE) } : null;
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

/** The current overview's lines file, for a page drawing some of its routes. Null if there's no overview yet. */
export async function currentOverviewLinesFile(): Promise<string | null> {
  return (await currentOverviewFiles())?.lines ?? null;
}

async function readOverviewFileResponse(name: string): Promise<Response | null> {
  const cacheKey = `overview-response/${name}`;
  const cached = await readCachedResponse(cacheKey);
  if (cached) return new Response(cached.body, { headers: overviewFileHeaders(name) });
  const object = await env.ASSETS_BUCKET.get(`overview/${name}`);
  if (!object) return null;
  const response = new Response(object.body, { headers: overviewFileHeaders(name) });
  waitUntil(writeCachedResponse(cacheKey, response.clone()));
  return response;
}

/**
 * A public overview file as a response, streamed from this data centre's cache or R2 without being decoded (the lines
 * file is about 2 MB). Browsers keep it for good: its name changes whenever its content does. Null if there's no
 * such public file (walking-times files stay internal).
 */
export async function overviewFileResponse(name: string): Promise<Response | null> {
  if (!PUBLIC_OVERVIEW_FILE.test(name)) return null;
  return readOverviewFileResponse(name);
}

function overviewFileHeaders(name: string): HeadersInit {
  return {
    "Content-Type": name.endsWith(".geojson") ? "application/geo+json" : "application/json",
    "Cache-Control": OVERVIEW_FILE_CACHE_CONTROL,
  };
}

/**
 * A reader of one kind of overview file that keeps what it last parsed, by file name: a file never changes, so it's
 * parsed once per isolate, and the same value is handed out every time. What's worked out from it and kept by
 * identity (route-overview.ts: search words, browsing order) is therefore worked out once too.
 */
function parsedOncePerFile<T>(parse: (json: unknown) => T): (file: string) => Promise<T | null> {
  let last: { file: string; parsed: T } | null = null;
  return async (file) => {
    if (last?.file === file) return last.parsed;
    const response = await readOverviewFileResponse(file);
    if (!response) return null;
    last = { file, parsed: parse(await response.json()) };
    return last.parsed;
  };
}

/** The routes file: about 130 KB of JSON. Read-only, as it's shared by every request in the isolate. */
const overviewRoutesIn = parsedOncePerFile((json) => json as readonly OverviewRoute[]);

/** A row's walking time, and how much longer its route takes a thru-hiker where that isn't 1. */
export interface OverviewWalkingTime {
  walkingSeconds: number;
  thruHikeTimeFactor?: number;
}

const walkingTimesIn = parsedOncePerFile(
  (json) =>
    new Map(
      (json as (OverviewWalkingTime & { id: string })[]).map(({ id, walkingSeconds, thruHikeTimeFactor }) => [
        id,
        { walkingSeconds, thruHikeTimeFactor },
      ]),
    ),
);

/**
 * The current overview: its files and every main route's summary. Null if there isn't one yet (before the routes
 * import's first run with it), or its routes file has gone, so the page can say so rather than fail.
 */
export async function loadCurrentOverview(): Promise<{
  files: OverviewFiles;
  routes: readonly OverviewRoute[];
} | null> {
  const files = await currentOverviewFiles();
  const routes = files ? await overviewRoutesIn(files.routes) : null;
  return files && routes ? { files: { routes: files.routes, lines: files.lines }, routes } : null;
}

/**
 * Every route's walking time (stages and variants too), by route id, as the routes import worked them out from
 * their profiles. Null before an overview with walking times exists, when routes show no time.
 */
export async function overviewWalkingTimes(): Promise<Map<string, OverviewWalkingTime> | null> {
  const file = (await currentOverviewFiles())?.walkingTimes;
  return file ? walkingTimesIn(file) : null;
}

/** Both the current lines file and walking times from a single read of `overview/current.json`. */
export async function loadOverviewLinesAndWalkingTimes(): Promise<{
  linesFile: string | null;
  walkingTimes: Map<string, OverviewWalkingTime> | null;
}> {
  const files = await currentOverviewFiles();
  if (!files) return { linesFile: null, walkingTimes: null };
  return {
    linesFile: files.lines,
    walkingTimes: files.walkingTimes ? await walkingTimesIn(files.walkingTimes) : null,
  };
}
