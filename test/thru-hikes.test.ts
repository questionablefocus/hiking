import { env, exports } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";

import { textOf } from "./support/html";
import { insertLongTrail } from "./support/long-trail";

/**
 * Routes too long to walk at the daily walking budget (the US long trails) show how long a thru-hike takes, in months:
 * 7.5 hours of walking a day and a rest day a week, with the Appalachian Trail slower for its rocky tread (its
 * thruHikeTimeFactor). Walking times are the import's (the overview's walking-times file), as for every route.
 */
const CREST = { id: "osm:relation:990201", slug: "test-crest-trail", name: "Test Crest Trail" };
const ROCKY = { id: "osm:relation:990202", slug: "test-rocky-trail", name: "Test Rocky Trail" };
const HOUR = 3600;

async function addWalkingTimes(entries: { id: string; walkingSeconds: number; thruHikeTimeFactor?: number }[]) {
  const pointer = await (await env.ASSETS_BUCKET.get("overview/current.json"))!.json<Record<string, string>>();
  const current = await (await env.ASSETS_BUCKET.get(pointer.walkingTimes))!.json<object[]>();
  const key = "overview/walking-times-0123456789ab.json"; // named like the import names them, by content
  const added = entries.map((entry) => ({ countries: ["us"], ...entry }));
  await env.ASSETS_BUCKET.put(key, JSON.stringify([...current, ...added]));
  await env.ASSETS_BUCKET.put("overview/current.json", JSON.stringify({ ...pointer, walkingTimes: key }));
}

async function routeStatsText(slug: string): Promise<string> {
  const html = await (await exports.default.fetch(`https://hiking.test/routes/${slug}`)).text();
  // The key facts, then the rest, folded under "More about the route".
  return `${await textOf(html, '[aria-label="Route stats"] dl')} ${await textOf(html, '[aria-label="More route stats"]')}`;
}

beforeAll(async () => {
  await insertLongTrail(CREST);
  await insertLongTrail(ROCKY);
  await addWalkingTimes([
    { id: CREST.id, walkingSeconds: 1031 * HOUR }, // the Pacific Crest Trail's
    { id: ROCKY.id, walkingSeconds: 864 * HOUR, thruHikeTimeFactor: 1.25 }, // the Appalachian Trail's
  ]);
});

describe("thru-hikes", () => {
  it("take about 5 months on a trail like the Pacific Crest Trail", async () => {
    const text = await routeStatsText(CREST.slug);

    expect(text).toContain("Thru-hike");
    expect(text).toContain("Thru-hike 5 months");
    expect(text).toContain("138 walking days and 19 rest days");
  });

  it("take longer where the trail's own time factor says its tread is slow, like the Appalachian Trail's", async () => {
    const text = await routeStatsText(ROCKY.slug);

    expect(text).toContain("Thru-hike 5½ months");
    expect(text).toContain("144 walking days and 20 rest days");
  });

  it("aren't how shorter multi-day routes are shown", async () => {
    const text = await routeStatsText("south-downs-way");

    expect(text).toContain("7 days");
    expect(text).not.toContain("Thru-hike");
  });
});
