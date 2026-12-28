import { env, exports } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";

import type { PlaceAlongRoute } from "~/lib/place-data";
import type { SavePlanRequest } from "~/lib/saved-plan";
import { defaultTripInputs, planTrip, type TripInputs, type WalkingDay } from "~/lib/trip-planner";
import { estimateWalkingSeconds } from "~/lib/walking-time";

import southDownsWayProfile from "../fixtures/seed/routes/r2/routes/osm-relation-77976/profile.json";
import seedRoutes from "../fixtures/seed/routes/routes.json";

const TOKEN_THAT_PASSES = "a-human";
const southDownsWay = seedRoutes.find((route) => route.slug === "south-downs-way")!;
let requestToSave: SavePlanRequest;
let nightNames: string[];

/** A different made-up address per request, so the rate limit only bites where a test means it to. */
let addressCount = 0;
function nextAddress(): string {
  addressCount += 1;
  return `198.51.100.${addressCount}`;
}

function postPlan(body: unknown, address = nextAddress()) {
  return exports.default.fetch("https://hiking.test/api/plans", {
    method: "POST",
    headers: { "Content-Type": "application/json", "CF-Connecting-IP": address },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

async function savePlan(changes: Partial<SavePlanRequest> = {}) {
  const response = await postPlan({ ...requestToSave, ...changes });
  return { response, body: await response.json<{ id: string; url: string; error?: string }>() };
}

async function fetchPage(path: string) {
  const response = await exports.default.fetch(`https://hiking.test${path}`);
  return { response, html: await response.text() };
}

beforeAll(async () => {
  const response = await exports.default.fetch("https://hiking.test/api/routes/south-downs-way/places?radius=2000");
  const { places } = await response.json<{ places: PlaceAlongRoute[] }>();
  const inputs: TripInputs = {
    ...defaultTripInputs(
      southDownsWayProfile,
      southDownsWay.distance_m / 1000,
      estimateWalkingSeconds(southDownsWayProfile),
    ),
    restAfterNights: [3],
  };
  const nights = planTrip(southDownsWayProfile, places, inputs).days.filter(
    (day): day is WalkingDay => day.kind === "walk" && day.overnight !== null,
  );
  nightNames = nights.map((day) => day.overnight!.place.name ?? "");
  requestToSave = {
    turnstileToken: TOKEN_THAT_PASSES,
    routeId: southDownsWay.id,
    inputs,
    overnights: Object.fromEntries(nights.map((day) => [day.walkingDayNumber, day.overnight!])),
  };
});

describe("saving a plan", () => {
  it("saves it behind an unguessable link", async () => {
    const first = await savePlan();
    const second = await savePlan();

    expect(first.response.status).toBe(201);
    expect(first.body.id).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(first.body.url).toBe(`https://hiking.test/plans/${first.body.id}`);
    expect(second.body.id).not.toBe(first.body.id);
  });

  it("refuses without a Turnstile check that passes, and saves nothing", async () => {
    const before = await env.CORE_DB.prepare("SELECT COUNT(*) AS count FROM plans").first<{ count: number }>();

    const { response } = await savePlan({ turnstileToken: "a-robot" });

    expect(response.status).toBe(403);
    const after = await env.CORE_DB.prepare("SELECT COUNT(*) AS count FROM plans").first<{ count: number }>();
    expect(after!.count).toBe(before!.count);
  });

  it.each<[string, (request: SavePlanRequest) => unknown]>([
    ["not JSON", () => "{"],
    ["no inputs", ({ inputs: _inputs, ...request }) => request],
    [
      "a stretch that ends before it starts",
      (request) => ({ ...request, inputs: { ...request.inputs, fromKm: 50, toKm: 10 } }),
    ],
    ["an unknown direction", (request) => ({ ...request, inputs: { ...request.inputs, direction: "sideways" } })],
    [
      "thousands of days",
      (request) => ({ ...request, inputs: { ...request.inputs, pace: { kind: "days", days: 5000 } } }),
    ],
    [
      "a made-up place ID",
      (request) => ({
        ...request,
        inputs: { ...request.inputs, dayEnds: { 1: { kind: "place", placeId: "<script>" } } },
      }),
    ],
    [
      "a night somewhere off the map",
      (request) => ({
        ...request,
        overnights: { 1: { ...request.overnights[1], place: { ...request.overnights[1].place, lat: 200 } } },
      }),
    ],
  ])("refuses a malformed plan (%s)", async (_case, malform) => {
    const response = await postPlan(malform(requestToSave));

    expect(response.status).toBe(400);
  });

  it("refuses a plan for a route that doesn't exist", async () => {
    expect((await savePlan({ routeId: "osm:relation:1" })).response.status).toBe(404);
  });

  it("refuses anything far bigger than a plan", async () => {
    const response = await postPlan({ ...requestToSave, padding: "x".repeat(70 * 1024) });

    expect(response.status).toBe(413);
  });

  it("allows only a few saves a minute from one address", async () => {
    const address = nextAddress();
    const statuses: number[] = [];
    for (let attempt = 0; attempt < 11; attempt++) {
      // oxlint-disable-next-line no-await-in-loop -- the limit is about requests one after another
      statuses.push((await postPlan(requestToSave, address)).status);
    }

    expect(statuses.slice(0, 10).every((status) => status === 201)).toBe(true);
    expect(statuses[10]).toBe(429);
  });
});

describe("a saved plan's page", () => {
  it("shows the trip day by day, with a title, description and Open Graph tags for sharing", async () => {
    const { body } = await savePlan();

    const { response, html } = await fetchPage(`/plans/${body.id}`);

    expect(response.status).toBe(200);
    expect(html).toContain("<title>8-day trip on the South Downs Way · Hiking</title>");
    expect(html).toContain('<meta property="og:title" content="8-day trip on the South Downs Way"/>');
    expect(html).toContain(`<meta property="og:url" content="https://hiking.test/plans/${body.id}"/>`);
    expect(html).toMatch(/<meta name="description" content="163\.6 km in 8 days, about 36 h of walking\. Nights at /);
    expect(html).toContain("Day 4: rest day");
    for (const name of nightNames) expect(html).toContain(name.replaceAll("&", "&amp;").replaceAll("'", "&#x27;"));
    expect(html).toContain(`href="/routes/south-downs-way/plan?from=${body.id}"`);
  });

  it("still shows each night's place after it has gone from the places data", async () => {
    const { body } = await savePlan();
    const firstNight = requestToSave.overnights[1];
    await env.PLACES_GB_DB.prepare("DELETE FROM places WHERE id = ?").bind(firstNight.place.id).run();
    await env.PLACES_GB_DB.prepare(
      `INSERT INTO import_runs (dataset, source, source_timestamp, started_at, finished_at, row_count, status)
       VALUES ('places', 'geofabrik:europe/united-kingdom', NULL, '2027-01-04T05:00:00Z', '2027-01-04T05:10:00Z', 1, 'succeeded')`,
    ).run();

    const { html } = await fetchPage(`/plans/${body.id}`);

    expect(html).toContain(firstNight.place.name!.replaceAll("'", "&#x27;"));
  });

  it("is not found for an unknown or malformed ID", async () => {
    expect((await fetchPage("/plans/AAAAAAAAAAAAAAAAAAAAAA")).response.status).toBe(404);
    expect((await fetchPage("/plans/not-a-plan")).response.status).toBe(404);
  });
});
