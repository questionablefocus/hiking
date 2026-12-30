import { exports } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";

import { textOf } from "./support/html";
import { insertLongTrail, TRAIL_LON } from "./support/long-trail";
import { fixturePlace, insertPlaces } from "./support/places";

/** Along the US long trails, shelters (the Appalachian Trail's lean-tos) and post offices are places too. */
const TRAIL = { id: "osm:relation:990301", slug: "test-shelter-trail", name: "Test Shelter Trail" };

async function placeKindsOn(slug: string): Promise<string> {
  const html = await (await exports.default.fetch(`https://hiking.test/routes/${slug}`)).text();
  return textOf(html, '[aria-label="Places along the route"] fieldset');
}

beforeAll(async () => {
  await insertLongTrail(TRAIL);
  await insertPlaces([
    fixturePlace({
      id: "osm:node:9300001",
      category: "shelter",
      name: "Springer Mountain Shelter",
      country: "us",
      lat: 42.5,
      lon: TRAIL_LON + 0.002,
    }),
  ]);
});

describe("kinds of place along a US trail", () => {
  it("include shelters and post offices", async () => {
    const kinds = await placeKindsOn(TRAIL.slug);

    expect(kinds).toContain("Shelters");
    expect(kinds).toContain("Post offices");
  });

  it("are looked up like any other kind of place", async () => {
    const response = await exports.default.fetch(
      `https://hiking.test/api/routes/${TRAIL.slug}/places?categories=shelter`,
    );
    const { places } = await response.json<{ places: { name: string }[] }>();

    expect(places.map((place) => place.name)).toEqual(["Springer Mountain Shelter"]);
  });

  it("aren't offered on routes elsewhere", async () => {
    const kinds = await placeKindsOn("south-downs-way");

    expect(kinds).toContain("Campsites");
    expect(kinds).not.toContain("Shelters");
    expect(kinds).not.toContain("Post offices");
  });
});
