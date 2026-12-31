import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";

import type { PlaceAlongRoute } from "~/lib/place-data";

import { expireImportVersionCache } from "./support/cache";
import { countPlacesDbReadsDuring } from "./support/d1-reads";
import { recordImportRun } from "./support/import-runs";
import { fetchFromSite } from "./support/site";

/** Rows one category's lookup on the South Downs Way at 2 km may read: 75 measured on the local seed, plus margin. */
const ONE_CATEGORY_READ_BUDGET = 100;
/** The same, but only within 3 km either way of one night's stop: 14 measured locally, plus margin. */
const NEAR_A_NIGHT_READ_BUDGET = 20;

let importCounter = 0;

/** Gives every test its own fresh import version so cached lookups from earlier tests never interfere. */
beforeEach(async () => {
  importCounter += 1;
  const second = String(importCounter).padStart(2, "0");
  await recordImportRun(env.PLACES_GB_DB, {
    dataset: "places",
    finishedAt: `2026-12-30T00:00:${second}Z`,
  });
  await expireImportVersionCache();
});

async function fetchPlaces(path: string): Promise<PlaceAlongRoute[]> {
  const response = await fetchFromSite(path);
  expect(response.status).toBe(200);
  return (await response.json<{ places: PlaceAlongRoute[] }>()).places;
}

describe("D1 reads for places along a route (PLAN 1.14)", () => {
  it("opening a route page looks up no places", async () => {
    const { result, rowsRead, queries } = await countPlacesDbReadsDuring(async () => {
      const response = await fetchFromSite("/routes/south-downs-way");
      await response.text();
      return response.status;
    });

    expect(result).toBe(200);
    expect(queries).toBe(0);
    expect(rowsRead).toBe(0);
  });

  it(`reads fewer than ${ONE_CATEGORY_READ_BUDGET} rows for one kind of place on the South Downs Way at 2 km`, async () => {
    const { result: places, rowsRead } = await countPlacesDbReadsDuring(() =>
      fetchPlaces("/api/routes/south-downs-way/places?radius=2000&categories=campsite"),
    );

    expect(places.length).toBeGreaterThan(0);
    expect(rowsRead).toBeGreaterThan(0);
    expect(rowsRead).toBeLessThan(ONE_CATEGORY_READ_BUDGET);
  });

  it(`reads fewer than ${NEAR_A_NIGHT_READ_BUDGET} rows for one kind of place around one night's stop`, async () => {
    const aroundNight = await countPlacesDbReadsDuring(() =>
      fetchPlaces("/api/routes/south-downs-way/places?radius=2000&categories=campsite&near=102"),
    );
    const wholeRoute = await countPlacesDbReadsDuring(() =>
      fetchPlaces("/api/routes/south-downs-way/places?radius=2000&categories=campsite"),
    );

    expect(aroundNight.result.length).toBeGreaterThan(0);
    expect(aroundNight.rowsRead).toBeGreaterThan(0);
    expect(aroundNight.rowsRead).toBeLessThan(NEAR_A_NIGHT_READ_BUDGET);
    expect(aroundNight.rowsRead).toBeLessThan(wholeRoute.rowsRead / 3);
  });

  it("reads nothing more when the same lookup is asked for again", async () => {
    const first = await countPlacesDbReadsDuring(() =>
      fetchPlaces("/api/routes/south-downs-way/places?radius=2000&categories=hostel"),
    );
    const second = await countPlacesDbReadsDuring(() =>
      fetchPlaces("/api/routes/south-downs-way/places?radius=2000&categories=hostel"),
    );

    expect(first.rowsRead).toBeGreaterThan(0);
    expect(second.rowsRead).toBe(0);
    expect(second.result).toEqual(first.result);
  });
});
