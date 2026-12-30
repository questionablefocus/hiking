/**
 * A made-up route as long as the Pacific Crest Trail (4,265 km), for trying the planner on a whole long-distance trail
 * locally: `node scripts/seed-fixtures.ts local` loads it (never into preview). It's generated, not committed: its
 * profile alone is 2.4 MB. Heights every 25 m, like a real route's profile, and a line with a point every 25 m,
 * about as dense as a real 10 m-simplified line. It isn't in the browsing overview: open /routes/long-test-trail.
 */
import type { RouteRow } from "./seed-rows.ts";

export const LONG_TEST_ROUTE_SLUG = "long-test-trail";
const ID = "osm:relation:990000001";
const LENGTH_M = 4_265_000;
const SAMPLE_SPACING_M = 25;
/** From near the Mexican border north towards Canada, swinging east and west so the line has some shape. */
const START: [number, number] = [-116.47, 32.59];
const METRES_PER_DEGREE_LAT = 111_320;

function heightAt(alongM: number): number {
  return Math.round((1500 + 900 * Math.sin(alongM / 37_000) + 150 * Math.sin(alongM / 1_900)) * 10) / 10;
}

function profileOf() {
  const distances: number[] = [];
  const elevations: number[] = [];
  for (let alongM = 0; alongM <= LENGTH_M; alongM += SAMPLE_SPACING_M) {
    distances.push(alongM);
    elevations.push(heightAt(alongM));
  }
  return { distances, elevations };
}

/** A point every 25 m: heading north, swinging up to 30 degrees either side of north over about 200 km. */
function lineOf(): [number, number][] {
  const points: [number, number][] = [START];
  let [lon, lat] = START;
  for (let alongM = SAMPLE_SPACING_M; alongM <= LENGTH_M; alongM += SAMPLE_SPACING_M) {
    const bearing = (Math.PI / 6) * Math.sin(alongM / 32_000);
    lat += (SAMPLE_SPACING_M * Math.cos(bearing)) / METRES_PER_DEGREE_LAT;
    lon += (SAMPLE_SPACING_M * Math.sin(bearing)) / (METRES_PER_DEGREE_LAT * Math.cos((lat * Math.PI) / 180));
    points.push([Math.round(lon * 1e6) / 1e6, Math.round(lat * 1e6) / 1e6]);
  }
  return points;
}

/** The smallest and largest of many numbers (spreading 170,000 into Math.min overflows the stack). */
function rangeOf(values: number[]): { min: number; max: number } {
  return values.reduce(({ min, max }, value) => ({ min: Math.min(min, value), max: Math.max(max, value) }), {
    min: Infinity,
    max: -Infinity,
  });
}

function climbOf(elevations: number[]): { ascent: number; descent: number } {
  let ascent = 0;
  let descent = 0;
  for (let index = 1; index < elevations.length; index++) {
    const change = elevations[index] - elevations[index - 1];
    if (change > 0) ascent += change;
    else descent -= change;
  }
  return { ascent: Math.round(ascent), descent: Math.round(descent) };
}

/** The route's row and its two R2 objects (line and profile), in the formats the routes import writes. */
export function longTestRoute(): { row: RouteRow; objects: { key: string; body: string; contentType: string }[] } {
  const { distances, elevations } = profileOf();
  const line = lineOf();
  const { ascent, descent } = climbOf(elevations);
  const lons = rangeOf(line.map(([lon]) => lon));
  const lats = rangeOf(line.map(([, lat]) => lat));
  const heights = rangeOf(elevations);
  const geometryKey = `routes/${ID.replace("osm:relation:", "osm-relation-")}/geometry.geojson`;
  const profileKey = `routes/${ID.replace("osm:relation:", "osm-relation-")}/profile.json`;
  const row: RouteRow = {
    id: ID,
    slug: LONG_TEST_ROUTE_SLUG,
    kind: "route",
    parent_id: null,
    position: null,
    source: "test",
    source_ref: "made up for local testing",
    countries: '["gb"]',
    name: "Long Test Trail",
    local_name: null,
    ref: null,
    network: "nwn",
    operator: null,
    website: null,
    waymark: null,
    distance_m: LENGTH_M,
    distance_official_m: null,
    ferry_m: 0,
    piece_count: 1,
    max_gap_m: 0,
    ascent_m: ascent,
    descent_m: descent,
    min_ele_m: heights.min,
    max_ele_m: heights.max,
    roundtrip: 0,
    sac_scale_share: "{}",
    surface_share: "{}",
    min_lon: lons.min,
    min_lat: lats.min,
    max_lon: lons.max,
    max_lat: lats.max,
    geometry_key: geometryKey,
    profile_key: profileKey,
    imported_at: "2026-12-30T00:00:00Z",
    source_updated_at: null,
  };
  const geometry = {
    type: "Feature",
    id: ID,
    properties: { name: row.name, distance_m: LENGTH_M },
    geometry: { type: "MultiLineString", coordinates: [line] },
  };
  const profile = {
    route_id: ID,
    dem: "made up",
    ascent_method: "every rise",
    distances_m: distances,
    elevations_m: elevations,
    piece_starts: [],
  };
  return {
    row,
    objects: [
      { key: geometryKey, body: JSON.stringify(geometry), contentType: "application/geo+json" },
      { key: profileKey, body: JSON.stringify(profile), contentType: "application/json" },
    ],
  };
}
