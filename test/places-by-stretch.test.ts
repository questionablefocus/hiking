import { exports } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";

import { fetchAs } from "./support/accounts";
import { textsOf } from "./support/html";
import { insertLongTrail, metresAlongTrailAt, TRAIL_LON } from "./support/long-trail";
import { fixturePlace, insertPlaces } from "./support/places";
import { signedInHaving } from "./support/settings";

/**
 * Places along a route over 1,000 km (the US long trails) are looked up a stretch at a time, never along the whole
 * route, which cost a Pacific Crest Trail lookup 90-220 ms of CPU against the free plan's 10 ms.
 */
const LONG = { id: "osm:relation:990401", slug: "test-thousand-km-trail", name: "Test Thousand Km Trail" };
const SPRING_LAT = 49.5; // about 945 km along

async function placesOf(query: string): Promise<{ status: number; body: { places?: { id: string }[] } }> {
  const response = await exports.default.fetch(`https://hiking.test/api/routes/${LONG.slug}/places?${query}`);
  return { status: response.status, body: await response.json() };
}

beforeAll(async () => {
  await insertLongTrail(LONG, { wholeFiles: false, northLat: 51 });
  await insertPlaces([
    fixturePlace({ id: "osm:node:9400001", category: "water", country: "us", lat: SPRING_LAT, lon: TRAIL_LON + 0.003 }),
  ]);
});

describe("places along a route over 1,000 km", () => {
  it("aren't looked up along the whole route", async () => {
    const { status } = await placesOf("categories=water");

    expect(status).toBe(400);
  });

  it("are looked up along a stretch of it, from the sections of its line alone", async () => {
    const springKm = Math.round(metresAlongTrailAt(SPRING_LAT) / 1000);
    const { status, body } = await placesOf(`categories=water&from=${springKm - 20}&to=${springKm + 30}`);

    expect(status).toBe(200);
    expect(body.places?.map((place) => place.id)).toEqual(["osm:node:9400001"]);
  });

  it("not along a stretch longer than 300 km", async () => {
    const { status } = await placesOf("categories=water&from=0&to=400");

    expect(status).toBe(400);
  });

  it("are offered on its page a 50 km stretch at a time, once some kind of place is chosen", async () => {
    const jar = await signedInHaving("ada.stretches@example.com", { placeCategories: ["water"] });
    const html = await (await fetchAs(jar, `/routes/${LONG.slug}`)).text();
    const stretches = await textsOf(html, '[aria-label="Places along the route"] option');

    expect(stretches[0]).toBe("Test Thousand Km Trail, km 0–50");
    expect(stretches).toHaveLength(23); // 1,112 km
  });
});

describe("places along a shorter route", () => {
  it("are still looked up along the whole route, with no stretch to choose", async () => {
    const jar = await signedInHaving("ada.whole-route@example.com", { placeCategories: ["water"] });
    const html = await (await fetchAs(jar, "/routes/south-downs-way")).text();

    expect(await textsOf(html, '[aria-label="Places along the route"] option')).toEqual([]);
  });
});
