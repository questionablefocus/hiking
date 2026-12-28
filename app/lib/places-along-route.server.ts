import { env } from "cloudflare:workers";

import { readCachedText, writeCachedText } from "./edge-cache.server";
import { latestImportRun } from "./import-runs.server";
import type { PlaceAlongRoute, PlaceCategory } from "./place-data";
import { profileDistancesOfPoints } from "./route-measure";
import { chunkRouteLine, expandBoundingBox, nearestPointOnChunk, type RouteChunk } from "./route-proximity";
import { readRouteGeometry, readRouteProfile, type RouteFiles } from "./routes.server";

/** Short enough that a chunk's box (grown by the radius) holds little that isn't near the route. */
const CHUNK_LENGTH_M = 7500;
const CACHE_TTL_SECONDS = 30 * 24 * 60 * 60;
const OSM_BROWSE_URL = "https://www.openstreetmap.org";

/** OSM tags worth showing for a place. Others stay in the database. */
const SHOWN_ATTRIBUTES = [
  "opening_hours",
  "phone",
  "contact:phone",
  "fee",
  "capacity",
  "beds",
  "rooms",
  "tents",
  "backpacker",
  "reservation",
  "drinking_water",
  "toilets",
  "shower",
  "operator",
];

/** The places database for each country, by ISO code. More bindings join as countries launch. */
const PLACES_DATABASES: Record<string, () => D1Database> = {
  gb: () => env.PLACES_GB_DB,
};

export interface PlacesQuery {
  radiusM: number;
  categories: PlaceCategory[];
}

interface PlaceRow {
  id: string;
  category: PlaceCategory;
  name: string | null;
  lat: number;
  lon: number;
  website: string | null;
  attributes: string;
}

/** `osm:node:123` → https://www.openstreetmap.org/node/123 */
export function osmUrlOf(placeId: string): string {
  const [, type, number] = placeId.split(":");
  return `${OSM_BROWSE_URL}/${type}/${number}`;
}

function shownAttributesOf(attributesJson: string): Record<string, string> {
  const attributes = JSON.parse(attributesJson) as Record<string, unknown>;
  return Object.fromEntries(
    SHOWN_ATTRIBUTES.flatMap((tag) => (typeof attributes[tag] === "string" ? [[tag, attributes[tag]]] : [])),
  );
}

async function loadRouteChunks(route: RouteFiles): Promise<RouteChunk[] | null> {
  const [geometry, profile] = await Promise.all([
    readRouteGeometry(route.geometryKey),
    readRouteProfile(route.profileKey),
  ]);
  const alongRoute = geometry && profile ? profileDistancesOfPoints(geometry, profile) : null;
  if (!geometry || !alongRoute) return null;
  return chunkRouteLine(geometry.geometry.coordinates, alongRoute, CHUNK_LENGTH_M);
}

/** One bounding-box query per chunk, on the (category, lat, lon) index. */
function placesInChunk(database: D1Database, chunk: RouteChunk, { radiusM, categories }: PlacesQuery) {
  const [west, south, east, north] = expandBoundingBox(chunk.bbox, radiusM);
  return database
    .prepare(
      `SELECT id, category, name, lat, lon, website, attributes FROM places
       WHERE category IN (${categories.map(() => "?").join(", ")}) AND lat BETWEEN ? AND ? AND lon BETWEEN ? AND ?`,
    )
    .bind(...categories, south, north, west, east);
}

interface NearestPlace {
  row: PlaceRow;
  offRouteM: number;
  alongRouteM: number;
}

function placeAlongRouteFrom({ row, offRouteM, alongRouteM }: NearestPlace): PlaceAlongRoute {
  return {
    id: row.id,
    category: row.category,
    name: row.name,
    lat: row.lat,
    lon: row.lon,
    website: row.website,
    attributes: shownAttributesOf(row.attributes),
    distanceOffRouteM: Math.round(offRouteM),
    kmAlongRoute: Math.round(alongRouteM / 100) / 10,
    osmUrl: osmUrlOf(row.id),
  };
}

/**
 * Every place within the radius of the line, each placed at its nearest point on the route, in walking order.
 * A place near a chunk boundary comes back from both chunks; the nearer measurement wins.
 */
async function queryPlacesAlongRoute(
  route: RouteFiles,
  chunks: RouteChunk[],
  query: PlacesQuery,
): Promise<PlaceAlongRoute[]> {
  const databases = route.countries.flatMap((country) => PLACES_DATABASES[country]?.() ?? []);
  const resultsByDatabase = await Promise.all(
    databases.map((database) => database.batch<PlaceRow>(chunks.map((chunk) => placesInChunk(database, chunk, query)))),
  );

  const nearestById = new Map<string, NearestPlace>();
  for (const results of resultsByDatabase) {
    results.forEach(({ results: rows }, chunkIndex) => {
      for (const row of rows) {
        const { offRouteM, alongRouteM } = nearestPointOnChunk(chunks[chunkIndex], [row.lon, row.lat]);
        const known = nearestById.get(row.id);
        if (offRouteM <= query.radiusM && (!known || offRouteM < known.offRouteM)) {
          nearestById.set(row.id, { row, offRouteM, alongRouteM });
        }
      }
    });
  }
  return [...nearestById.values()].toSorted((a, b) => a.alongRouteM - b.alongRouteM).map(placeAlongRouteFrom);
}

/** Changes whenever either dataset is re-imported, so cached answers never outlive their data. */
async function cacheKeyFor(route: RouteFiles, { radiusM, categories }: PlacesQuery): Promise<string> {
  const [routesImport, placesImport] = await Promise.all([latestImportRun("routes"), latestImportRun("places")]);
  return [
    "places-along-route/v2",
    route.id,
    routesImport?.finishedAt ?? "no-routes-import",
    placesImport?.finishedAt ?? "no-places-import",
    radiusM,
    categories.toSorted().join(","),
  ].join("/");
}

/**
 * Places within `radiusM` of the route, as the JSON text of an array, nearest point first along the route. Worked
 * out from the route's line and the places databases of the countries it passes through, and kept in the data
 * centre's cache as text, so a cached answer is sent on without being parsed. Null if the route's line is missing.
 */
export async function placesAlongRouteJson(route: RouteFiles, query: PlacesQuery): Promise<string | null> {
  const cacheKey = await cacheKeyFor(route, query);
  const cached = await readCachedText(cacheKey);
  if (cached !== null) return cached;

  const chunks = await loadRouteChunks(route);
  if (!chunks) return null;
  const json = JSON.stringify(await queryPlacesAlongRoute(route, chunks, query));
  await writeCachedText(cacheKey, json, CACHE_TTL_SECONDS);
  return json;
}

/** The same places, parsed, for working with on the server (rendering a saved plan, say). */
export async function findPlacesAlongRoute(route: RouteFiles, query: PlacesQuery): Promise<PlaceAlongRoute[] | null> {
  const json = await placesAlongRouteJson(route, query);
  return json === null ? null : (JSON.parse(json) as PlaceAlongRoute[]);
}
