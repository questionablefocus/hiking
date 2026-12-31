import { exports } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";

import { type CookieJar, fetchAs } from "./support/accounts";
import { textOf, textsOf } from "./support/html";
import { insertLongTrail, TRAIL_LON } from "./support/long-trail";
import { fixturePlace, insertPlaces } from "./support/places";
import { signedInHaving } from "./support/settings";

/** Along the US long trails, shelters (the Appalachian Trail's lean-tos) and post offices are places too. */
const TRAIL = { id: "osm:relation:990301", slug: "test-shelter-trail", name: "Test Shelter Trail" };

/** The kinds of place the settings page offers. */
async function placeKindsOffered(): Promise<string> {
  const html = await (await exports.default.fetch("https://hiking.test/settings")).text();
  return textOf(html, '[aria-labelledby="places-setting"] fieldset');
}

/** What a route page says about the places it shows. */
async function placesShownOn(jar: CookieJar, slug: string): Promise<string> {
  const html = await (await fetchAs(jar, `/routes/${slug}`)).text();
  const [shown] = await textsOf(html, '[aria-label="Places along the route"] p');
  return shown;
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
  it("include shelters and post offices, which settings offer", async () => {
    const kinds = await placeKindsOffered();

    expect(kinds).toContain("Trail shelters");
    expect(kinds).toContain("Post offices");
  });

  it("are looked up like any other kind of place", async () => {
    const response = await exports.default.fetch(
      `https://hiking.test/api/routes/${TRAIL.slug}/places?categories=shelter`,
    );
    const { places } = await response.json<{ places: { name: string }[] }>();

    expect(places.map((place) => place.name)).toEqual(["Springer Mountain Shelter"]);
  });

  it("are shown along the US trails, and not along routes elsewhere", async () => {
    const jar = await signedInHaving("ada.shelters@example.com", { placeCategories: ["shelter", "campsite"] });

    expect(await placesShownOn(jar, TRAIL.slug)).toBe("Campsites, Trail shelters · within 2 km");
    expect(await placesShownOn(jar, "south-downs-way")).toBe("Campsites · within 2 km");
  });

  it("chosen alone, say on routes elsewhere that none of them are there", async () => {
    const jar = await signedInHaving("ada.only-shelters@example.com", { placeCategories: ["shelter"] });

    expect(await placesShownOn(jar, "south-downs-way")).toBe(
      "None of the kinds of place you chose are found along this route.",
    );
  });
});
