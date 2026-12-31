import { env, exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

import { IMPORT_VERSION_CACHE_KEY } from "~/lib/data-version.server";
import { forgetCached } from "~/lib/edge-cache.server";
import type { PlaceAlongRoute } from "~/lib/place-data";

import { fixturePlace, insertPlaces } from "./support/places";

const YHA_TRULEIGH_HILL = "osm:way:365077500";
/** About 3 km north of the South Downs Way at Truleigh Hill. */
const THREE_KM_OFF_THE_DOWNS = fixturePlace({
  id: "osm:node:900001",
  name: "Off the Downs",
  lat: 50.909,
  lon: -0.2666,
});

/** A campsite for one test, where THREE_KM_OFF_THE_DOWNS is. */
function campsiteOffTheDowns(id: string, fields: Record<string, string | null>) {
  return fixturePlace({ ...THREE_KM_OFF_THE_DOWNS, id, ...fields });
}

async function placesAlong(slug: string, query = "") {
  const response = await exports.default.fetch(`https://hiking.test/api/routes/${slug}/places?${query}`);
  const body = await response.json<{ places: PlaceAlongRoute[]; radiusM: number; error?: string }>();
  return { response, body, places: body.places };
}

async function recordPlacesImport(finishedAt: string) {
  await env.PLACES_GB_DB.prepare(
    `INSERT INTO import_runs (dataset, source, source_timestamp, started_at, finished_at, row_count, status)
     VALUES ('places', 'geofabrik:europe/united-kingdom', NULL, ?, ?, 1, 'succeeded')`,
  )
    .bind(finishedAt, finishedAt)
    .run();
  await forgetCached(IMPORT_VERSION_CACHE_KEY);
}

describe("GET /api/routes/:slug/places", () => {
  it("lists the places to stay near the South Downs Way in the order you reach them, including YHA Truleigh Hill", async () => {
    const { response, body, places } = await placesAlong("south-downs-way", "categories=hostel,campsite");

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toMatch(/public, max-age=\d+/);
    expect(body.radiusM).toBe(2000);
    expect(places.find((place) => place.id === YHA_TRULEIGH_HILL)).toMatchObject({
      category: "hostel",
      name: "YHA Truleigh Hill",
      website: "https://www.yha.org.uk/hostel/yha-truleigh-hill",
      osmUrl: "https://www.openstreetmap.org/way/365077500",
    });
    const kmMarks = places.map((place) => place.kmAlongRoute);
    expect(kmMarks).toEqual(kmMarks.toSorted((a, b) => a - b));
    expect(kmMarks[0]).toBeGreaterThanOrEqual(0);
    expect(kmMarks.at(-1)).toBeLessThanOrEqual(163.6);
  });

  it("places YHA Truleigh Hill about two thirds of the way from Winchester, right next to the path", async () => {
    const { places } = await placesAlong("south-downs-way", "categories=hostel");

    const truleighHill = places.find((place) => place.id === YHA_TRULEIGH_HILL)!;
    expect(truleighHill.kmAlongRoute).toBeGreaterThan(100);
    expect(truleighHill.kmAlongRoute).toBeLessThan(125);
    expect(truleighHill.distanceOffRouteM).toBeLessThan(200);
  });

  it("looks a route through several countries up once in the shared places database", async () => {
    const ukOnly = (await placesAlong("south-downs-way", "categories=hostel&radius=1000")).places;
    await env.CORE_DB.prepare(
      `UPDATE routes SET countries = '["gb","es","fr","de"]' WHERE slug = 'south-downs-way'`,
    ).run();
    await recordPlacesImport("2026-12-29T04:00:00Z");

    const crossBorder = (await placesAlong("south-downs-way", "categories=hostel&radius=1000")).places;

    const ids = crossBorder.map((place) => place.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.toSorted()).toEqual(ukOnly.map((place) => place.id).toSorted());
  });

  it("leaves out places beyond the radius", async () => {
    await insertPlaces([THREE_KM_OFF_THE_DOWNS]);

    const within2km = (await placesAlong("south-downs-way", "categories=campsite&radius=2000")).places;
    const within5km = (await placesAlong("south-downs-way", "categories=campsite&radius=5000")).places;

    expect(within2km.every((place) => place.distanceOffRouteM <= 2000)).toBe(true);
    expect(within2km.map((place) => place.id)).not.toContain(THREE_KM_OFF_THE_DOWNS.id);
    const offTheDowns = within5km.find((place) => place.id === THREE_KM_OFF_THE_DOWNS.id);
    expect(offTheDowns?.distanceOffRouteM).toBeGreaterThan(2500);
    expect(offTheDowns?.distanceOffRouteM).toBeLessThan(3500);
  });

  it("only lists the categories asked for, and every category by default", async () => {
    const pubs = (await placesAlong("south-downs-way", "categories=pub")).places;
    const everything = (await placesAlong("south-downs-way")).places;

    expect(pubs.length).toBeGreaterThan(0);
    expect(new Set(pubs.map((place) => place.category))).toEqual(new Set(["pub"]));
    expect(new Set(everything.map((place) => place.category)).size).toBeGreaterThan(5);
  });

  it("returns a few useful OSM tags for each place, not all of them", async () => {
    const { places } = await placesAlong("south-downs-way", "categories=campsite");

    expect(places.find((place) => place.id === "osm:node:5071454400")?.attributes).toEqual({ tents: "yes" });
  });

  it("labels an unnamed place by who runs it and where it is, when its OSM tags say", async () => {
    await insertPlaces([
      campsiteOffTheDowns("osm:node:900011", {
        name: null,
        attributes: JSON.stringify({ operator: "National Trust", "addr:street": "Mill Lane" }),
      }),
      campsiteOffTheDowns("osm:node:900012", { name: null, attributes: JSON.stringify({ "addr:city": "Steyning" }) }),
      campsiteOffTheDowns("osm:node:900013", { name: null, attributes: JSON.stringify({ fee: "yes" }) }),
      campsiteOffTheDowns("osm:node:900014", {
        name: "Named Farm",
        attributes: JSON.stringify({ operator: "A Farmer" }),
      }),
    ]);

    await recordPlacesImport("2026-12-29T04:30:00Z");
    const { places } = await placesAlong("south-downs-way", "categories=campsite&radius=5000");
    const labelOf = (id: string) => places.find((place) => place.id === id)?.unnamedLabel;

    expect(labelOf("osm:node:900011")).toBe("National Trust campsite on Mill Lane");
    expect(labelOf("osm:node:900012")).toBe("Campsite in Steyning");
    expect(labelOf("osm:node:900013")).toBeNull();
    expect(labelOf("osm:node:900014")).toBeNull();
  });

  it("works its answer out again once the places are re-imported", async () => {
    const before = (await placesAlong("south-downs-way", "categories=bothy&radius=5000")).places;
    await insertPlaces([{ ...THREE_KM_OFF_THE_DOWNS, id: "osm:node:900002", category: "bothy" }]);
    const cached = (await placesAlong("south-downs-way", "categories=bothy&radius=5000")).places;
    await recordPlacesImport("2026-12-29T05:00:00Z");
    const afterImport = (await placesAlong("south-downs-way", "categories=bothy&radius=5000")).places;

    expect(cached).toEqual(before);
    expect(afterImport.map((place) => place.id)).toContain("osm:node:900002");
  });

  it("can look only around one point on the route, such as a night's stop", async () => {
    const { body, places } = await placesAlong("south-downs-way", "categories=hostel,campsite&near=101.8");

    expect((body as unknown as { nearKm: number }).nearKm).toBe(102);
    expect(places.map((place) => place.id)).toContain(YHA_TRULEIGH_HILL);
    expect(places.length).toBeGreaterThan(0);
    for (const place of places) {
      expect(place.kmAlongRoute).toBeGreaterThanOrEqual(99);
      expect(place.kmAlongRoute).toBeLessThanOrEqual(105);
    }
  });

  it("clamps an out-of-range near km mark to the end of the route and handles out-of-range stretches cleanly", async () => {
    const nearPastEnd = await placesAlong("south-downs-way", "categories=hostel&near=500");
    expect(nearPastEnd.response.status).toBe(200);
    expect((nearPastEnd.body as unknown as { nearKm: number }).nearKm).toBe(163.5);

    const stretchPastEnd = await placesAlong("south-downs-way", "categories=hostel&from=500&to=600");
    expect(stretchPastEnd.response.status).toBe(200);
    expect(stretchPastEnd.places).toEqual([]);
  });

  it("ignores whitespace-only near query parameters instead of treating them as km 0", async () => {
    const { response, body } = await placesAlong("south-downs-way", "categories=hostel&near=%20");

    expect(response.status).toBe(200);
    expect((body as unknown as { nearKm: number | null }).nearKm).toBeNull();
  });

  it.each([
    "near=-1",
    "near=far",
    "from=%20&to=10",
    "from=0&to=%20",
    "radius=0",
    "radius=1500",
    "radius=4500",
    "radius=5001",
    "radius=1.5",
    "categories=shop&radius=10000",
    "categories=castle",
    "categories=pub,castle",
  ])("rejects a malformed query (%s)", async (query) => {
    const { response, body } = await placesAlong("south-downs-way", query);

    expect(response.status).toBe(400);
    expect(body.error).toBeTruthy();
  });

  it("responds 404 for a route that doesn't exist", async () => {
    expect((await placesAlong("no-such-route")).response.status).toBe(404);
  });
});

describe("resupply further off the route", () => {
  it("shops and post offices can be looked up as far as 20 km away", async () => {
    const response = await exports.default.fetch(
      "https://hiking.test/api/routes/south-downs-way/places?radius=20000&categories=shop,post_office",
    );

    expect(response.status).toBe(200);
  });

  it("other kinds of place only as far as 5 km", async () => {
    const response = await exports.default.fetch(
      "https://hiking.test/api/routes/south-downs-way/places?radius=20000&categories=shop,campsite",
    );

    expect(response.status).toBe(400);
  });
});
