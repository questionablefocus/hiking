import { exports } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";

import { insertLongTrail, metresAlongTrailAt, TRAIL_LON } from "./support/long-trail";
import { fixturePlace, insertPlaces } from "./support/places";

/**
 * A lookup near one night's stop on a 4,000 km trail mustn't parse the trail's whole line and profile: that alone
 * costs most of a free-plan Worker's 10 ms of CPU. Long routes have their line in 50 km sections along them too.
 */
const WITH_SECTIONS_ONLY = { id: "osm:relation:990101", slug: "sectioned-trail", name: "Sectioned Trail" };
const WITHOUT_SECTIONS = { id: "osm:relation:990102", slug: "unsectioned-trail", name: "Unsectioned Trail" };
const SPRING_LAT = 44.2;

interface PlacesAnswer {
  places: { id: string; kmAlongRoute: number }[];
}

async function placesOf(slug: string, query: string): Promise<{ status: number; body: PlacesAnswer }> {
  const response = await exports.default.fetch(`https://hiking.test/api/routes/${slug}/places?${query}`);
  return { status: response.status, body: (await response.json()) as PlacesAnswer };
}

beforeAll(async () => {
  await insertLongTrail(WITH_SECTIONS_ONLY, { wholeFiles: false });
  await insertLongTrail(WITHOUT_SECTIONS, { sections: false });
  await insertPlaces([
    fixturePlace({
      id: "osm:node:9100001",
      category: "water",
      country: "us",
      lat: SPRING_LAT,
      lon: TRAIL_LON + 0.003,
    }),
  ]);
});

describe("places near a night's stop on a long route", () => {
  const nearTheSpring = `categories=water&near=${Math.round(metresAlongTrailAt(SPRING_LAT) / 1000)}`;

  it("are found from the sections of the line around the stop alone", async () => {
    const { status, body } = await placesOf(WITH_SECTIONS_ONLY.slug, nearTheSpring);

    expect(status).toBe(200);
    expect(body.places.map((place) => place.id)).toEqual(["osm:node:9100001"]);
    expect(body.places[0].kmAlongRoute).toBeCloseTo(metresAlongTrailAt(SPRING_LAT) / 1000, 0);
  });

  it("are still found from the whole line and profile when the route has no sections", async () => {
    const { status, body } = await placesOf(WITHOUT_SECTIONS.slug, nearTheSpring);

    expect(status).toBe(200);
    expect(body.places.map((place) => place.id)).toEqual(["osm:node:9100001"]);
  });

  it("along the whole route still come from the whole line and profile", async () => {
    const { status } = await placesOf(WITH_SECTIONS_ONLY.slug, "categories=water");

    expect(status).toBe(404); // this trail was stored without them
  });
});
