/**
 * Exports the places within 5 km of some pilot routes from a places database into fixtures/seed/places/places.json,
 * for local development and end-to-end tests. Reads only. Needs `wrangler login` for the remote databases.
 *
 *   node scripts/export-places-fixture.ts [route slug ...]
 *
 * Defaults to the South Downs Way and the West Highland Way: the South West Coast Path alone has about 16,000
 * places within 5 km, too many for a fixture.
 */
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import type { RouteGeometry } from "../app/lib/route-data.ts";
import { profileDistancesOfPoints } from "../app/lib/route-measure.ts";
import { boxContains, chunkRouteLine, latitudeBands, nearestPointOnChunk } from "../app/lib/route-proximity.ts";
import type { ElevationProfile } from "../app/lib/walking-time.ts";
import { PLACES_SEED_FILE, ROUTES_SEED_DIRECTORY } from "./lib/seed-rows.ts";

const PLACES_DATABASE = "hiking-places-gb";
const DEFAULT_ROUTE_SLUGS = ["south-downs-way", "west-highland-way"];
const RADIUS_M = 5000;
const CHUNK_LENGTH_M = 7500;
const COLUMNS =
  "id, source, source_ref, country, category, name, lat, lon, website, attributes, imported_at, source_updated_at";
/** Matches `PLACE_CATEGORIES` in `app/lib/place-data.ts` so SQLite uses the `(category, lat, lon)` index. */
const PLACE_CATEGORIES = [
  "campsite",
  "bothy",
  "hut",
  "hostel",
  "guesthouse",
  "hotel",
  "water",
  "shop",
  "pub",
  "cafe",
  "station",
  "shelter",
  "post_office",
] as const;
const CATEGORY_LIST_SQL = PLACE_CATEGORIES.map((category) => `'${category}'`).join(", ");

interface PlaceRow {
  id: string;
  lat: number;
  lon: number;
  [column: string]: string | number | null;
}

function readJson<T>(file: string): T {
  return JSON.parse(readFileSync(file, "utf8")) as T;
}

function queryRemote(database: string, sql: string): PlaceRow[][] {
  const output = execFileSync(
    "pnpm",
    ["exec", "wrangler", "d1", "execute", database, "--remote", "--json", "--command", sql],
    { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 },
  );
  return (JSON.parse(output) as { results: PlaceRow[] }[]).map(({ results }) => results);
}

function placesNearRoute(database: string, route: { slug: string; geometry_key: string; profile_key: string }) {
  const geometry = readJson<RouteGeometry>(path.join(ROUTES_SEED_DIRECTORY, "r2", route.geometry_key));
  const profile = readJson<ElevationProfile>(path.join(ROUTES_SEED_DIRECTORY, "r2", route.profile_key));
  const alongRoute = profileDistancesOfPoints(geometry, profile);
  if (!alongRoute) throw new Error(`The line and profile of ${route.slug} don't match`);
  const chunks = chunkRouteLine(geometry.geometry.coordinates, alongRoute, CHUNK_LENGTH_M);
  const bands = latitudeBands(chunks, RADIUS_M);
  if (bands.length === 0) return [];
  const statements = bands.map(({ box: [west, south, east, north] }) => {
    return `SELECT ${COLUMNS} FROM places WHERE category IN (${CATEGORY_LIST_SQL}) AND lat BETWEEN ${south} AND ${north} AND lon BETWEEN ${west} AND ${east}`;
  });
  const resultsByBand = queryRemote(database, statements.join(";\n"));
  return resultsByBand.flatMap((places, bandIndex) =>
    places.filter((place) => {
      const position: [number, number] = [place.lon, place.lat];
      return bands[bandIndex].chunks.some(
        ({ chunk, box }) => boxContains(box, position) && nearestPointOnChunk(chunk, position).offRouteM <= RADIUS_M,
      );
    }),
  );
}

function exportPlacesFixture(database: string, routeSlugs: string[]) {
  const allRoutes = readJson<{ slug: string; geometry_key: string; profile_key: string }[]>(
    path.join(ROUTES_SEED_DIRECTORY, "routes.json"),
  );
  const routesBySlug = new Map(allRoutes.map((route) => [route.slug, route]));
  const missingSlugs = routeSlugs.filter((slug) => !routesBySlug.has(slug));
  if (missingSlugs.length > 0) {
    throw new Error(`Unknown route slug(s): ${missingSlugs.join(", ")}`);
  }
  const routes = routeSlugs.map((slug) => routesBySlug.get(slug)!);
  const placesById = new Map<string, PlaceRow>();
  for (const route of routes) {
    const places = placesNearRoute(database, route);
    for (const place of places) placesById.set(place.id, place);
    console.log(`${route.slug}: ${places.length} places within ${RADIUS_M / 1000} km`);
  }
  const places = [...placesById.values()].toSorted((a, b) => a.id.localeCompare(b.id));
  writeFileSync(PLACES_SEED_FILE, `${JSON.stringify(places, null, 1)}\n`);
  console.log(`Wrote ${places.length} places to ${PLACES_SEED_FILE}`);
}

const requestedSlugs = process.argv.slice(2);
exportPlacesFixture(PLACES_DATABASE, requestedSlugs.length > 0 ? requestedSlugs : DEFAULT_ROUTE_SLUGS);
