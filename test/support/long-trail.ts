import { env } from "cloudflare:workers";

import { fixtureRoute, insertRoutes } from "./routes";

/**
 * A long north-south trail in the US, like the Pacific Crest Trail: 667 km along longitude 120 W from 41 to 47 N,
 * latitudes Europe shares. Its line has a point every 0.05 degrees (about 5.6 km).
 */
export const TRAIL_LON = -120;
export const SOUTH_LAT = 41;
export const NORTH_LAT = 47;
const METRES_PER_DEGREE_OF_LATITUDE = 111_195;
const POINT_SPACING_DEGREES = 0.05;
/** As the routes import writes them (along_sections.py, docs/schema.md). */
const SECTION_LENGTH_M = 50_000;

export const TRAIL_LENGTH_M = lengthToLatitude(NORTH_LAT);

function lengthToLatitude(northLat: number): number {
  return Math.round((northLat - SOUTH_LAT) * METRES_PER_DEGREE_OF_LATITUDE);
}

/** How far along the trail a latitude is. */
export function metresAlongTrailAt(lat: number): number {
  return Math.round((lat - SOUTH_LAT) * METRES_PER_DEGREE_OF_LATITUDE);
}

function trailPoints(northLat: number): [number, number][] {
  const points: [number, number][] = [];
  for (let lat = SOUTH_LAT; lat <= northLat + 1e-9; lat += POINT_SPACING_DEGREES) {
    points.push([TRAIL_LON, Number(lat.toFixed(2))]);
  }
  return points;
}

function trailProfile(lengthM: number) {
  const distances = [];
  for (let distanceM = 0; distanceM < lengthM; distanceM += 25) distances.push(distanceM);
  distances.push(lengthM);
  return { distances_m: distances, elevations_m: distances.map(() => 1500), piece_starts: [] };
}

/** The trail's line in 50 km sections, each with the points reaching into it and their distances along it. */
function trailSections(northLat: number) {
  const points = trailPoints(northLat);
  const along = points.map(([, lat]) => metresAlongTrailAt(lat));
  const sections = [];
  for (let fromM = 0; fromM < lengthToLatitude(northLat); fromM += SECTION_LENGTH_M) {
    const toM = fromM + SECTION_LENGTH_M;
    const first = Math.max(0, along.findIndex((distance) => distance >= fromM) - 1);
    const afterLast = along.findIndex((distance) => distance > toM);
    const last = afterLast === -1 ? along.length - 1 : afterLast;
    sections.push({
      from_m: fromM,
      to_m: toM,
      pieces: [{ points: points.slice(first, last + 1), along_m: along.slice(first, last + 1) }],
    });
  }
  return sections;
}

/**
 * Stores the trail as the routes import would: its row, and in R2 its line and profile (unless `wholeFiles` is
 * false) and its along-route sections (unless `sections` is false). It runs north to `northLat`: 47 N, 667 km, unless
 * given (48 N makes it 778 km, 51 N 1,112 km).
 */
export async function insertLongTrail(
  route: { id: string; slug: string; name: string },
  { wholeFiles = true, sections = true, northLat = NORTH_LAT } = {},
) {
  const lengthM = lengthToLatitude(northLat);
  const folder = `routes/osm-relation-${route.id.split(":").at(-1)}`;
  if (wholeFiles) {
    const geometry = {
      type: "Feature",
      properties: {},
      geometry: { type: "MultiLineString", coordinates: [trailPoints(northLat)] },
    };
    await env.ASSETS_BUCKET.put(`${folder}/geometry.geojson`, JSON.stringify(geometry));
    await env.ASSETS_BUCKET.put(`${folder}/profile.json`, JSON.stringify(trailProfile(lengthM)));
  }
  if (sections) {
    await Promise.all(
      trailSections(northLat).map((section, index) =>
        env.ASSETS_BUCKET.put(`${folder}/along/${index}.json`, JSON.stringify(section)),
      ),
    );
  }
  await insertRoutes([
    fixtureRoute({
      ...route,
      countries: '["us"]',
      distance_m: lengthM,
      geometry_key: `${folder}/geometry.geojson`,
      profile_key: `${folder}/profile.json`,
      min_lat: SOUTH_LAT,
      max_lat: northLat,
      min_lon: TRAIL_LON,
      max_lon: TRAIL_LON,
    }),
  ]);
}
