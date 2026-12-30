import { env } from "cloudflare:workers";

import { readCachedText, writeCachedText } from "./edge-cache.server";
import { latestImportChange } from "./import-runs.server";
import { NEAR_POINT_WINDOW_M, type PlaceAlongRoute, type PlaceCategory, unnamedPlaceLabel } from "./place-data";
import { profileDistancesOfPoints } from "./route-measure";
import {
  boxContains,
  chunkRouteLine,
  chunksBetween,
  type LatitudeBand,
  latitudeBands,
  nearestPointOnChunk,
  type RouteChunk,
} from "./route-proximity";
import { readAlongRouteSection, readRouteGeometry, readRouteProfile, type RouteFiles } from "./routes.server";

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

/**
 * The places database for each country, by ISO code. Every country shares one database (decision 2026-12-29: D1's
 * free plan allows 10), still bound as PLACES_GB_DB because the UK came first.
 */
const PLACES_DATABASES: Record<string, () => D1Database> = {
  gb: () => env.PLACES_GB_DB,
  es: () => env.PLACES_GB_DB,
  pt: () => env.PLACES_GB_DB,
  fr: () => env.PLACES_GB_DB,
  it: () => env.PLACES_GB_DB,
  ch: () => env.PLACES_GB_DB,
  us: () => env.PLACES_GB_DB,
};

/**
 * Countries whose places are also in a partial index of their own (migrations/places-gb/0006: the US trails, whose
 * latitudes overlap Europe's). A lookup along a route entirely in one of them names its country, so SQLite uses that
 * index and reads only its rows, not every row of the category at the same latitudes worldwide.
 */
const COUNTRIES_WITH_OWN_INDEX: ReadonlySet<string> = new Set(["us"]);

/** The one country a route's lookups can be confined to, if the route is entirely in a country with its own index. */
function ownIndexCountryOf(countries: string[]): string | null {
  return countries.length === 1 && COUNTRIES_WITH_OWN_INDEX.has(countries[0]) ? countries[0] : null;
}

/** The databases holding a route's places, each once however many of the route's countries share it. */
function placesDatabasesFor(countries: string[]): D1Database[] {
  return [...new Set(countries.flatMap((country) => PLACES_DATABASES[country]?.() ?? []))];
}

export interface PlacesQuery {
  radiusM: number;
  categories: PlaceCategory[];
  /** Only places within NEAR_POINT_WINDOW_M of this km mark along the route (a night's stop), if given. */
  nearKm?: number;
  /** Only places along this stretch of the route, from and to km marks along it (at most MAX_PLACES_STRETCH_KM). */
  stretchKm?: [number, number];
}

/** Whether a query covers the whole route, rather than a window around a point or a stretch of it. */
export function isWholeRouteQuery({ nearKm, stretchKm }: PlacesQuery): boolean {
  return nearKm === undefined && stretchKm === undefined;
}

/** The stretch of the route a query covers, in metres along it: all of it, a window around a point, or a stretch. */
function alongRangeOf({ nearKm, stretchKm }: PlacesQuery): [number, number] {
  if (nearKm !== undefined) return [nearKm * 1000 - NEAR_POINT_WINDOW_M, nearKm * 1000 + NEAR_POINT_WINDOW_M];
  if (stretchKm !== undefined) return [stretchKm[0] * 1000, stretchKm[1] * 1000];
  return [0, Infinity];
}

/** What the bounding-box queries return: just enough to measure each place against the route. */
interface PlacePosition {
  id: string;
  category: PlaceCategory;
  lat: number;
  lon: number;
}

/** The rest of a place, fetched only for the places that turn out to be near the route. */
interface PlaceDetails {
  id: string;
  name: string | null;
  website: string | null;
  attributes: string;
}

/** D1 allows 100 bound values a statement. */
const IDS_PER_DETAILS_QUERY = 90;

/** `osm:node:123` → https://www.openstreetmap.org/node/123 */
export function osmUrlOf(placeId: string): string {
  const [, type, number] = placeId.split(":");
  return `${OSM_BROWSE_URL}/${type}/${number}`;
}

function shownAttributesOf(attributes: Record<string, unknown>): Record<string, string> {
  return Object.fromEntries(
    SHOWN_ATTRIBUTES.flatMap((tag) => (typeof attributes[tag] === "string" ? [[tag, attributes[tag]]] : [])),
  );
}

/**
 * Routes longer than this also have their line in sections of SECTION_LENGTH_M along it (the routes import's
 * along_sections.py; docs/schema.md), so a lookup near one night's stop reads a few kilometres of line rather than
 * parsing a 4,000 km trail's whole line and profile, which alone costs most of a free-plan Worker's 10 ms of CPU.
 */
const LONG_ROUTE_M = 200_000;
const SECTION_LENGTH_M = 50_000;

/** The chunks of the route a lookup needs: from the sections covering its stretch when it has them, else all. */
async function loadRouteChunks(route: RouteFiles, query: PlacesQuery): Promise<RouteChunk[] | null> {
  if (!isWholeRouteQuery(query) && route.distanceM > LONG_ROUTE_M) {
    const chunks = await loadSectionChunks(route, alongRangeOf(query));
    if (chunks) return chunks;
  }
  return loadWholeRouteChunks(route);
}

/** Chunks from the sections covering `fromM` to `toM`, or null if any of them is missing. */
async function loadSectionChunks(route: RouteFiles, [fromM, toM]: [number, number]): Promise<RouteChunk[] | null> {
  const lastSection = Math.ceil(route.distanceM / SECTION_LENGTH_M) - 1;
  const first = Math.max(0, Math.floor(fromM / SECTION_LENGTH_M));
  const last = Math.min(lastSection, Math.floor(toM / SECTION_LENGTH_M));
  const folder = route.geometryKey.slice(0, route.geometryKey.lastIndexOf("/"));
  const sections = await Promise.all(
    Array.from({ length: last - first + 1 }, (_, offset) =>
      readAlongRouteSection(`${folder}/along/${first + offset}.json`),
    ),
  );
  const found = sections.filter((section) => section !== null);
  if (found.length < sections.length) return null;
  return found.flatMap(({ pieces }) =>
    chunkRouteLine(
      pieces.map((piece) => piece.points),
      pieces.map((piece) => piece.along_m),
      CHUNK_LENGTH_M,
    ),
  );
}

async function loadWholeRouteChunks(route: RouteFiles): Promise<RouteChunk[] | null> {
  const [geometry, profile] = await Promise.all([
    readRouteGeometry(route.geometryKey),
    readRouteProfile(route.profileKey),
  ]);
  const alongRoute = geometry && profile ? profileDistancesOfPoints(geometry, profile) : null;
  if (!geometry || !alongRoute) return null;
  return chunkRouteLine(geometry.geometry.coordinates, alongRoute, CHUNK_LENGTH_M);
}

/**
 * One bounding-box query per latitude band, on the (category, lat, lon) index, or on a country's own partial index.
 * The country is written into the SQL, not bound, so SQLite can see the query matches the partial index's
 * condition; it comes from COUNTRIES_WITH_OWN_INDEX, never from the request.
 */
function placesInBand(database: D1Database, band: LatitudeBand, { categories }: PlacesQuery, country: string | null) {
  const [west, south, east, north] = band.box;
  const inCountry = country ? `country = '${country}' AND ` : "";
  return database
    .prepare(
      `SELECT id, category, lat, lon FROM places
       WHERE ${inCountry}category IN (${categories.map(() => "?").join(", ")})
         AND lat BETWEEN ? AND ? AND lon BETWEEN ? AND ?`,
    )
    .bind(...categories, south, north, west, east);
}

interface NearestPlace {
  place: PlacePosition;
  /** The places database the place came from. */
  database: D1Database;
  offRouteM: number;
  alongRouteM: number;
}

/** D1 rows read by a batch, from each statement's `meta` (what the free plan's daily read limit counts). */
function rowsReadBy(results: D1Result[]): number {
  return results.reduce((total, result) => total + (result.meta.rows_read ?? 0), 0);
}

/** Names, websites and attributes for the places near the route, a few batched statements per database. */
async function detailsOf(nearest: NearestPlace[]): Promise<{ details: Map<string, PlaceDetails>; rowsRead: number }> {
  const candidatesByDatabase = new Map<D1Database, NearestPlace[]>();
  for (const candidate of nearest) {
    const candidates = candidatesByDatabase.get(candidate.database) ?? [];
    candidates.push(candidate);
    candidatesByDatabase.set(candidate.database, candidates);
  }
  const batches = [...candidatesByDatabase].map(([database, candidates]) => {
    const statements = [];
    for (let start = 0; start < candidates.length; start += IDS_PER_DETAILS_QUERY) {
      const ids = candidates.slice(start, start + IDS_PER_DETAILS_QUERY).map((candidate) => candidate.place.id);
      statements.push(
        database
          .prepare(`SELECT id, name, website, attributes FROM places WHERE id IN (${ids.map(() => "?").join(", ")})`)
          .bind(...ids),
      );
    }
    return statements.length > 0 ? database.batch<PlaceDetails>(statements) : Promise.resolve([]);
  });
  const results = (await Promise.all(batches)).flat();
  return {
    details: new Map(results.flatMap(({ results: rows }) => rows.map((row) => [row.id, row]))),
    rowsRead: rowsReadBy(results),
  };
}

function placeAlongRouteFrom(
  { place, offRouteM, alongRouteM }: NearestPlace,
  details: PlaceDetails | undefined,
): PlaceAlongRoute {
  const tags = details ? (JSON.parse(details.attributes) as Record<string, unknown>) : {};
  const name = details?.name ?? null;
  return {
    id: place.id,
    category: place.category,
    name,
    lat: place.lat,
    lon: place.lon,
    website: details?.website ?? null,
    attributes: shownAttributesOf(tags),
    unnamedLabel: name ? null : unnamedPlaceLabel(place.category, tags),
    distanceOffRouteM: Math.round(offRouteM),
    kmAlongRoute: Math.round(alongRouteM / 100) / 10,
    osmUrl: osmUrlOf(place.id),
  };
}

/**
 * Every place within the radius of the line, each placed at its nearest point on the route, in walking order.
 * A place near a chunk boundary comes back from both chunks; the nearer measurement wins. The bounding-box queries
 * return positions only, and the rest is fetched for the places kept: CPU time is tight on the Workers Free plan.
 */
async function queryPlacesAlongRoute(
  route: RouteFiles,
  chunks: RouteChunk[],
  query: PlacesQuery,
): Promise<{ places: PlaceAlongRoute[]; rowsRead: number }> {
  const databases = placesDatabasesFor(route.countries);
  const bands = latitudeBands(chunks, query.radiusM);
  const resultsByDatabase = await Promise.all(
    databases.map((database) =>
      database.batch<PlacePosition>(
        bands.map((band) => placesInBand(database, band, query, ownIndexCountryOf(route.countries))),
      ),
    ),
  );

  const [fromAlongM, toAlongM] = alongRangeOf(query);
  const nearestById = new Map<string, NearestPlace>();
  resultsByDatabase.forEach((results, databaseIndex) => {
    results.forEach(({ results: places }, bandIndex) => {
      for (const place of places) {
        const position: [number, number] = [place.lon, place.lat];
        // Only the chunks whose own grown boxes hold the place can be within the radius of it.
        for (const { chunk, box } of bands[bandIndex].chunks) {
          if (!boxContains(box, position)) continue;
          const { offRouteM, alongRouteM } = nearestPointOnChunk(chunk, position);
          const known = nearestById.get(place.id);
          const isInRange = offRouteM <= query.radiusM && alongRouteM >= fromAlongM && alongRouteM <= toAlongM;
          if (isInRange && (!known || offRouteM < known.offRouteM)) {
            nearestById.set(place.id, { place, database: databases[databaseIndex], offRouteM, alongRouteM });
          }
        }
      }
    });
  });
  const nearest = [...nearestById.values()].toSorted((a, b) => a.alongRouteM - b.alongRouteM);
  const { details, rowsRead: detailsRowsRead } = await detailsOf(nearest);
  return {
    places: nearest.map((candidate) => placeAlongRouteFrom(candidate, details.get(candidate.place.id))),
    rowsRead: resultsByDatabase.reduce((total, results) => total + rowsReadBy(results), detailsRowsRead),
  };
}

/**
 * Changes whenever either dataset is re-imported, so cached answers never outlive their data. Partial imports count:
 * while a new country's places load over several days, each day's run adds some.
 */
async function cacheKeyFor(route: RouteFiles, query: PlacesQuery): Promise<string> {
  const { radiusM, categories } = query;
  const [routesImport, placesImport] = await Promise.all([latestImportChange("routes"), latestImportChange("places")]);
  return [
    "places-along-route/v4",
    route.id,
    routesImport ?? "no-routes-import",
    placesImport ?? "no-places-import",
    radiusM,
    categories.toSorted().join(","),
    stretchKeyOf(query),
  ].join("/");
}

function stretchKeyOf({ nearKm, stretchKm }: PlacesQuery): string {
  if (nearKm !== undefined) return `near-${nearKm}`;
  if (stretchKm !== undefined) return `stretch-${stretchKm[0]}-${stretchKm[1]}`;
  return "whole-route";
}

/**
 * Places within `radiusM` of the route, as the JSON text of an array, nearest point first along the route. Worked
 * out from the route's line and the places databases of the countries it passes through, and kept in the data
 * centre's cache as text, so a cached answer is sent on without being parsed. Null if the route's line is missing.
 */
export async function placesAlongRouteJson(route: RouteFiles, query: PlacesQuery): Promise<string | null> {
  const cacheKey = await cacheKeyFor(route, query);
  const cached = await readCachedText(cacheKey);
  if (cached !== null) {
    logPlacesLookup(route, query, { cache: "hit", rowsRead: 0 });
    return cached;
  }

  const chunks = await loadRouteChunks(route, query);
  if (!chunks) return null;
  const { places, rowsRead } = await queryPlacesAlongRoute(route, chunksBetween(chunks, ...alongRangeOf(query)), query);
  logPlacesLookup(route, query, { cache: "miss", rowsRead, places: places.length });
  const json = JSON.stringify(places);
  await writeCachedText(cacheKey, json, CACHE_TTL_SECONDS);
  return json;
}

/**
 * One log line per places lookup, with the D1 rows it read (the free plan allows 5M a day; PLAN 1.14), so reads can
 * be watched in production logs. The two small `import_runs` lookups for the cache key aren't counted.
 */
function logPlacesLookup(
  route: RouteFiles,
  { radiusM, categories, nearKm, stretchKm }: PlacesQuery,
  outcome: { cache: "hit" | "miss"; rowsRead: number; places?: number },
) {
  console.log(
    JSON.stringify({
      event: "places-along-route",
      route: route.slug,
      radiusM,
      categories: categories.join(","),
      nearKm: nearKm ?? null,
      stretchKm: stretchKm ?? null,
      ...outcome,
    }),
  );
}

/** The same places, parsed, for working with on the server (rendering a saved plan, say). */
export async function findPlacesAlongRoute(route: RouteFiles, query: PlacesQuery): Promise<PlaceAlongRoute[] | null> {
  const json = await placesAlongRouteJson(route, query);
  return json === null ? null : (JSON.parse(json) as PlaceAlongRoute[]);
}
