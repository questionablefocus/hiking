import { env, exports } from "cloudflare:workers";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { fixturePlace, insertPlaces } from "./support/places";
import { fixtureRoute, insertRoutes } from "./support/routes";

/**
 * A long north-south trail in the US, like the Pacific Crest Trail, whose latitudes (41-47 N here) are also Europe's.
 * Lookups along it must read only US places (the US partial index, migrations/places-gb/0006), not every place of
 * the category at the same latitudes worldwide (data-spike/d6/FINDINGS.md section 3.5).
 */
const TRAIL = { id: "osm:relation:990001", slug: "test-crest-trail", name: "Test Crest Trail" };
const TRAIL_LON = -120;
const SOUTH_LAT = 41;
const NORTH_LAT = 47;
const EUROPEAN_WATER_POINTS = 300;
const US_WATER_POINTS_BY_THE_TRAIL = 12;
const METRES_PER_DEGREE_OF_LATITUDE = 111_195;

function trailLine(): number[][] {
  const points = [];
  for (let lat = SOUTH_LAT; lat <= NORTH_LAT + 1e-9; lat += 0.05) points.push([TRAIL_LON, Number(lat.toFixed(2))]);
  return points;
}

function trailProfile(lengthM: number) {
  const distances = [];
  for (let distanceM = 0; distanceM < lengthM; distanceM += 25) distances.push(distanceM);
  distances.push(Math.round(lengthM));
  return { distances_m: distances, elevations_m: distances.map(() => 1500), piece_starts: [] };
}

async function insertTrail() {
  const lengthM = (NORTH_LAT - SOUTH_LAT) * METRES_PER_DEGREE_OF_LATITUDE;
  const prefix = "routes/osm-relation-990001";
  const geometry = {
    type: "Feature",
    properties: {},
    geometry: { type: "MultiLineString", coordinates: [trailLine()] },
  };
  await env.ASSETS_BUCKET.put(`${prefix}/geometry.geojson`, JSON.stringify(geometry));
  await env.ASSETS_BUCKET.put(`${prefix}/profile.json`, JSON.stringify(trailProfile(lengthM)));
  await insertRoutes([
    fixtureRoute({
      ...TRAIL,
      countries: '["us"]',
      geometry_key: `${prefix}/geometry.geojson`,
      profile_key: `${prefix}/profile.json`,
      min_lat: SOUTH_LAT,
      max_lat: NORTH_LAT,
      min_lon: TRAIL_LON,
      max_lon: TRAIL_LON,
    }),
  ]);
}

async function insertWaterPoints() {
  const european = Array.from({ length: EUROPEAN_WATER_POINTS }, (_, index) =>
    fixturePlace({
      id: `osm:node:${8_000_000 + index}`,
      category: "water",
      country: "es",
      lat: SOUTH_LAT + (index / EUROPEAN_WATER_POINTS) * (NORTH_LAT - SOUTH_LAT),
      lon: -5 + (index % 10),
    }),
  );
  const byTheTrail = Array.from({ length: US_WATER_POINTS_BY_THE_TRAIL }, (_, index) =>
    fixturePlace({
      id: `osm:node:${9_000_000 + index}`,
      category: "water",
      country: "us",
      lat: SOUTH_LAT + 0.25 + index * 0.5,
      lon: TRAIL_LON + 0.005,
    }),
  );
  await insertPlaces([...european, ...byTheTrail]);
}

interface PlacesLookup {
  event?: string;
  cache: "hit" | "miss";
  rowsRead: number;
  places: number;
}

async function placesLookupDuring(act: () => Promise<unknown>): Promise<PlacesLookup> {
  const log = vi.spyOn(console, "log");
  await act();
  const lookups = log.mock.calls.flatMap(([line]) => {
    if (typeof line !== "string" || !line.startsWith("{")) return [];
    const entry = JSON.parse(line) as PlacesLookup;
    return entry.event === "places-along-route" ? [entry] : [];
  });
  return lookups[0];
}

beforeAll(async () => {
  await insertTrail();
  await insertWaterPoints();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("D1 reads for places along a US trail (PLAN D6)", () => {
  it("finds the trail's water points and reads none of Europe's at the same latitudes", async () => {
    const lookup = await placesLookupDuring(() =>
      exports.default.fetch(`https://hiking.test/api/routes/${TRAIL.slug}/places?radius=2000&categories=water`),
    );

    expect(lookup).toMatchObject({ cache: "miss", places: US_WATER_POINTS_BY_THE_TRAIL });
    expect(lookup.rowsRead).toBeLessThan(EUROPEAN_WATER_POINTS / 5);
  });
});
