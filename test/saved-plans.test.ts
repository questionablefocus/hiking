import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { SavePlanRequest } from "~/lib/saved-plan";

import { attributeOf, textOf } from "./support/html";
import { fixtureRoute, insertRoutes, seedRoute } from "./support/routes";
import { fetchFromSite, fetchPage, SITE, settingsForEveryTest, withSettings } from "./support/site";

// Saving as anyone, after a Turnstile check, as PR previews do, where signing in is off. With signing in
// on, only a signed-in person can save: test/sign-in-to-plan.test.ts.
settingsForEveryTest({ AUTH_ISSUER: "" });

const TOKEN_THAT_PASSES = "a-human";
const southDownsWay = seedRoute("south-downs-way");
const ROUTE_LENGTH_KM = southDownsWay.distance_m / 1000;

/** Plain literal HTTP wire-contract fixture for a 7-walking-day + 1 rest-day South Downs Way trip. */
const STARRED_FOR_NIGHT_2 = {
  id: "osm:node:8001001",
  name: "The Shepherd & Dog",
  unnamedLabel: null,
  category: "pub" as const,
  lat: 50.896,
  lon: -0.251,
  kmAlongRoute: 46.7,
  distanceOffRouteM: 420,
  website: "https://example.com/shepherd-and-dog",
  phone: "+44 1273 000001",
  osmUrl: "https://www.openstreetmap.org/node/8001001",
};

const STARRED_NEAR_NO_NIGHT = {
  id: "osm:node:8001002",
  name: "Midday Inn",
  unnamedLabel: null,
  category: "pub" as const,
  lat: 50.955,
  lon: -0.82,
  kmAlongRoute: 11.5,
  distanceOffRouteM: 310,
  website: null,
  phone: null,
  osmUrl: "https://www.openstreetmap.org/node/8001002",
};

function wirePlanRequest(overrides: Partial<SavePlanRequest> = {}): SavePlanRequest {
  return {
    turnstileToken: TOKEN_THAT_PASSES,
    routeId: southDownsWay.id,
    inputs: {
      direction: "forward",
      fromKm: 0,
      toKm: ROUTE_LENGTH_KM,
      days: [
        { endKm: 23.4 },
        { endKm: 46.7 },
        { endKm: 70.1 },
        { endKm: 70.1, rest: true },
        { endKm: 93.5 },
        { endKm: 116.8 },
        { endKm: 140.2 },
        { endKm: ROUTE_LENGTH_KM },
      ],
    },
    starred: [STARRED_FOR_NIGHT_2, STARRED_NEAR_NO_NIGHT],
    ...overrides,
  };
}

/** A different made-up address per request, so the rate limit only bites where a test means it to. */
let addressCount = 0;
function nextAddress(): string {
  addressCount += 1;
  return `198.51.100.${addressCount}`;
}

function postPlan(body: unknown, address = nextAddress()) {
  return fetchFromSite("/api/plans", {
    method: "POST",
    headers: { "Content-Type": "application/json", "CF-Connecting-IP": address },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

async function savePlan(changes: Partial<SavePlanRequest> = {}) {
  const response = await postPlan(wirePlanRequest(changes));
  return { response, body: await response.json<{ id: string; url: string; error?: string }>() };
}

/** `count` walking days of equal length over `[fromKm, toKm]`. */
function equalDays(fromKm: number, toKm: number, count: number) {
  return Array.from({ length: count }, (_, index) => ({ endKm: fromKm + ((toKm - fromKm) * (index + 1)) / count }));
}

afterEach(async () => {
  vi.restoreAllMocks();
  await env.CORE_DB.batch([
    env.CORE_DB.prepare("DELETE FROM route_aliases WHERE old_id IN ('osm:relation:999888', 'osm:relation:999889')"),
    env.CORE_DB.prepare("DELETE FROM routes WHERE id = 'osm:relation:999777'"),
  ]);
});

describe("saving a plan", () => {
  it("saves it behind an unguessable link", async () => {
    const first = await savePlan();
    const second = await savePlan();

    expect(first.response.status).toBe(201);
    expect(first.body.id).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(first.body.url).toBe(`${SITE}/plans/${first.body.id}`);
    expect(second.body.id).not.toBe(first.body.id);
  });

  it("refuses without a Turnstile check that passes, and saves nothing", async () => {
    const before = await env.CORE_DB.prepare("SELECT COUNT(*) AS count FROM plans").first<{ count: number }>();

    const { response } = await savePlan({ turnstileToken: "a-robot" });

    expect(response.status).toBe(403);
    const after = await env.CORE_DB.prepare("SELECT COUNT(*) AS count FROM plans").first<{ count: number }>();
    expect(after!.count).toBe(before!.count);
  });

  it("fails closed with 403 when TURNSTILE_SECRET_KEY is missing or siteverify returns 500", async () => {
    const before = await env.CORE_DB.prepare("SELECT COUNT(*) AS count FROM plans").first<{ count: number }>();

    const withoutSecret = await withSettings({ TURNSTILE_SECRET_KEY: "" }, () => savePlan());
    expect(withoutSecret.response.status).toBe(403);

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementationOnce(() => Promise.resolve(new Response("error", { status: 500 })));
    try {
      const siteverifyDown = await savePlan();
      expect(siteverifyDown.response.status).toBe(403);
    } finally {
      fetchSpy.mockRestore();
    }

    const after = await env.CORE_DB.prepare("SELECT COUNT(*) AS count FROM plans").first<{ count: number }>();
    expect(after!.count).toBe(before!.count);
  });

  it.each<[string, (request: SavePlanRequest) => unknown]>([
    ["not JSON", () => "{"],
    ["no inputs", ({ inputs: _inputs, ...request }) => request],
    ["an empty Turnstile token", (request) => ({ ...request, turnstileToken: "" })],
    ["a whitespace Turnstile token", (request) => ({ ...request, turnstileToken: "   " })],
    ["an empty route ID", (request) => ({ ...request, routeId: "" })],
    [
      "a stretch that ends before it starts",
      (request) => ({ ...request, inputs: { ...request.inputs, fromKm: 50, toKm: 10 } }),
    ],
    [
      "a stretch shorter than 0.5 km",
      (request) => ({ ...request, inputs: { direction: "forward", fromKm: 10, toKm: 10.2, days: [{ endKm: 10.2 }] } }),
    ],
    ["an unknown direction", (request) => ({ ...request, inputs: { ...request.inputs, direction: "sideways" } })],
    [
      "a day ending off the stretch",
      (request) => ({ ...request, inputs: { ...request.inputs, days: [{ endKm: 500 }] } }),
    ],
    [
      "days out of order",
      (request) => ({ ...request, inputs: { ...request.inputs, days: request.inputs.days.toReversed() } }),
    ],
    [
      "a last day that stops short of the end of the stretch",
      (request) => ({ ...request, inputs: { ...request.inputs, days: request.inputs.days.slice(0, -1) } }),
    ],
    [
      "a rest day somewhere other than where the day before ended",
      (request) => ({
        ...request,
        inputs: { ...request.inputs, days: request.inputs.days.map((day) => (day.rest ? { ...day, endKm: 1 } : day)) },
      }),
    ],
    [
      "two rest days in a row",
      (request) => ({
        ...request,
        inputs: { ...request.inputs, days: request.inputs.days.flatMap((day) => (day.rest ? [day, day] : [day])) },
      }),
    ],
    [
      "a rest day before any walking",
      (request) => ({
        ...request,
        inputs: { ...request.inputs, days: [{ endKm: 0, rest: true }, ...request.inputs.days] },
      }),
    ],
    [
      "more days than the stretch has room for, at 0.5 km a day or more",
      (request) => ({
        ...request,
        inputs: { ...request.inputs, days: equalDays(request.inputs.fromKm, request.inputs.toKm, 400) },
      }),
    ],
    ["a made-up place ID", (request) => ({ ...request, starred: [{ ...request.starred[0], id: "<script>" }] })],
    ["a place somewhere off the map", (request) => ({ ...request, starred: [{ ...request.starred[0], lat: 200 }] })],
    ["a place starred twice", (request) => ({ ...request, starred: [request.starred[0], request.starred[0]] })],
  ])("refuses a malformed plan (%s)", async (_case, malform) => {
    const response = await postPlan(malform(wirePlanRequest()));

    expect(response.status).toBe(400);
  });

  it("refuses a plan for a route that doesn't exist", async () => {
    expect((await savePlan({ routeId: "osm:relation:1" })).response.status).toBe(404);
  });

  it("refuses a plan that goes beyond the end of its route", async () => {
    const { response } = await savePlan({
      inputs: { direction: "forward", fromKm: 15_000, toKm: 15_001, days: [{ endKm: 15_001 }] },
    });

    expect(response.status).toBe(400);
  });

  it("refuses anything far bigger than a plan, counting UTF-8 bytes as it streams", async () => {
    const response = await postPlan({ ...wirePlanRequest(), padding: "x".repeat(600 * 1024) });
    expect(response.status).toBe(413);

    // 200k three-byte characters fit in 512k UTF-16 code units, but exceed 512 KiB in UTF-8 bytes.
    const multiByteBody = JSON.stringify({ ...wirePlanRequest(), padding: "€".repeat(200 * 1024) });
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(multiByteBody));
        controller.close();
      },
    });
    const streamed = await fetchFromSite("/api/plans", {
      method: "POST",
      headers: { "Content-Type": "application/json", "CF-Connecting-IP": nextAddress() },
      body: stream,
    });
    expect(streamed.status).toBe(413);
  });

  it("rejects GET and answers 405 with Allow: POST for other write methods", async () => {
    const getResponse = await fetchFromSite("/api/plans");
    expect(getResponse.status).toBe(400);

    for (const method of ["PUT", "DELETE", "PATCH"]) {
      // oxlint-disable-next-line no-await-in-loop -- checking each non-POST write method in turn
      const response = await fetchFromSite("/api/plans", { method });
      expect(response.status).toBe(405);
      expect(response.headers.get("Allow")).toBe("POST");
    }
  });

  it("allows only a few saves a minute from one address", async () => {
    const address = nextAddress();
    const request = wirePlanRequest();
    const statuses: number[] = [];
    for (let attempt = 0; attempt < 11; attempt++) {
      // oxlint-disable-next-line no-await-in-loop -- the limit is about requests one after another
      statuses.push((await postPlan(request, address)).status);
    }

    expect(statuses.slice(0, 10).every((status) => status === 201)).toBe(true);
    expect(statuses[10]).toBe(429);
  });
});

describe("a saved plan's page", () => {
  it("shows the trip night by night, with each night's starred options, and tags for sharing", async () => {
    const { body } = await savePlan();

    const { response, html } = await fetchPage(`/plans/${body.id}`);

    expect(response.status).toBe(200);
    expect(await textOf(html, "title")).toBe("8-day trip on the South Downs Way · Hiking");
    expect(await attributeOf(html, 'meta[property="og:title"]', "content")).toBe("8-day trip on the South Downs Way");
    expect(await attributeOf(html, 'meta[property="og:url"]', "content")).toBe(`${SITE}/plans/${body.id}`);
    expect(await attributeOf(html, 'meta[name="description"]', "content")).toMatch(
      /^163\.6 km in 8 days\. Places to consider: /,
    );
    expect(await textOf(html, '[aria-label="Day 4"]')).toContain("Day 4: rest day");
    expect(await textOf(html, 'ul[aria-label="Options for night 2"]')).toContain(STARRED_FOR_NIGHT_2.name);
    expect(await textOf(html, 'ul[aria-label="Other starred places"]')).toContain(STARRED_NEAR_NO_NIGHT.name);
    expect(await attributeOf(html, `a[href="/routes/south-downs-way/plan?from=${body.id}"]`, "href")).toBe(
      `/routes/south-downs-way/plan?from=${body.id}`,
    );
  });

  it("saves a whole long-distance trip: 200 walking days with five starred places a night", async () => {
    const days = equalDays(0, ROUTE_LENGTH_KM, 200);
    const inputs = { direction: "forward" as const, fromKm: 0, toKm: ROUTE_LENGTH_KM, days };
    const starred = days.slice(0, -1).flatMap((day, night) =>
      Array.from({ length: 5 }, (_, index) => ({
        ...STARRED_FOR_NIGHT_2,
        id: `osm:node:${9_000_000 + night * 5 + index}`,
        kmAlongRoute: day.endKm,
      })),
    );

    const { response, body } = await savePlan({ inputs, starred });

    expect(response.status).toBe(201);
    const { html } = await fetchPage(`/plans/${body.id}`);
    expect(await textOf(html, "title")).toBe("200-day trip on the South Downs Way · Hiking");
    expect(await textOf(html, '[aria-label="Day 200"]')).toContain("Day 200");
  });

  it("lists every day's stretch and distance from the plan alone, and leaves the climb and time to the browser", async () => {
    const { body } = await savePlan();

    const { html } = await fetchPage(`/plans/${body.id}`);

    const firstDay = await textOf(html, '[aria-label="Day 1"]');
    expect(firstDay).toContain("0.0 km to 23.4 km along the route");
    expect(firstDay).toContain("23.4 km · ↑ … · ↓ … · about …");
    expect(await textOf(html, "article header")).toContain(
      "8 days · including 1 rest day · 163.6 km · about … walking",
    );
  });

  it("is shown from the plan alone, even when its starred places aren't in the places database", async () => {
    const { body } = await savePlan();

    const { html } = await fetchPage(`/plans/${body.id}`);

    expect(await textOf(html, 'ul[aria-label="Options for night 2"]')).toContain(STARRED_FOR_NIGHT_2.name);
  });

  it("sanitizes HTML in starred place names and rejects javascript: website URLs", async () => {
    const hostilePlace = {
      ...STARRED_FOR_NIGHT_2,
      id: "osm:node:8001999",
      name: '<script>alert("xss")</script> & <b>Inn</b>',
      website: "javascript:alert(1)",
    };
    const { response, body } = await savePlan({ starred: [hostilePlace] });
    expect(response.status).toBe(201);

    const { html } = await fetchPage(`/plans/${body.id}`);

    expect(html).not.toContain('<script>alert("xss")</script>');
    expect(html).not.toContain("<b>Inn</b>");
    expect(await attributeOf(html, 'a[href^="javascript:"]', "href")).toBeNull();
    expect(await textOf(html, 'ul[aria-label="Options for night 2"]')).toContain(hostilePlace.name);
  });

  it("returns 404 when the plan's route has been removed", async () => {
    const temporaryRoute = fixtureRoute({
      id: "osm:relation:999777",
      slug: "ephemeral-way",
      name: "Ephemeral Way",
    });
    await insertRoutes([temporaryRoute]);
    const lengthKm = temporaryRoute.distance_m / 1000;
    const { response, body } = await savePlan({
      routeId: temporaryRoute.id,
      inputs: { direction: "forward", fromKm: 0, toKm: lengthKm, days: [{ endKm: lengthKm }] },
      starred: [],
    });
    expect(response.status).toBe(201);
    expect((await fetchPage(`/plans/${body.id}`)).response.status).toBe(200);

    await env.CORE_DB.prepare("DELETE FROM routes WHERE id = ?").bind(temporaryRoute.id).run();

    expect((await fetchPage(`/plans/${body.id}`)).response.status).toBe(404);
  });

  it("is not found for a plan saved by the first planner, which isn't shown any more", async () => {
    const id = "v1PlanFromBeforeA42xxx";
    await env.CORE_DB.prepare(
      `INSERT OR REPLACE INTO plans (id, route_id, route_slug, version, plan, created_at, updated_at)
       VALUES (?, ?, 'south-downs-way', 1, '{"version":1}', '2026-12-28T18:00:00Z', '2026-12-28T18:00:00Z')`,
    )
      .bind(id, southDownsWay.id)
      .run();

    expect((await fetchPage(`/plans/${id}`)).response.status).toBe(404);
    expect((await fetchPage(`/routes/south-downs-way/plan?from=${id}`)).response.status).toBe(200);
  });

  it("still opens a saved plan and starts Edit a copy (?from=) after its route was recreated via route_aliases", async () => {
    const oldRouteId = "osm:relation:999888";
    await env.CORE_DB.prepare(
      "INSERT OR REPLACE INTO route_aliases (old_id, new_id, created_at) VALUES (?, ?, '2026-12-30T00:00:00Z')",
    )
      .bind(oldRouteId, southDownsWay.id)
      .run();

    const planId = "AliasedRoutePlanId1234";
    const request = wirePlanRequest();
    const storedPlan = {
      version: 2,
      route: { id: oldRouteId, slug: "south-downs-way", name: "South Downs Way" },
      inputs: request.inputs,
      starred: request.starred,
      createdAt: "2026-12-30T00:00:00Z",
      updatedAt: "2026-12-30T00:00:00Z",
    };
    await env.CORE_DB.prepare(
      `INSERT OR REPLACE INTO plans (id, route_id, route_slug, version, plan, created_at, updated_at)
       VALUES (?, ?, 'south-downs-way', 2, ?, '2026-12-30T00:00:00Z', '2026-12-30T00:00:00Z')`,
    )
      .bind(planId, oldRouteId, JSON.stringify(storedPlan))
      .run();

    const summary = await fetchPage(`/plans/${planId}`);
    expect(summary.response.status).toBe(200);
    expect(await textOf(summary.html, "h2")).toContain("South Downs Way");

    const plannerFromAlias = await fetchPage(`/routes/south-downs-way/plan?from=${planId}`);
    expect(plannerFromAlias.response.status).toBe(200);
    expect(plannerFromAlias.response.headers.get("Cache-Control")).toBe("public, no-cache");
    const plannerData = await (await fetchFromSite(`/routes/south-downs-way/plan.data?from=${planId}`)).text();
    expect(plannerData).toContain(STARRED_FOR_NIGHT_2.id);
    expect(plannerData).toContain(STARRED_NEAR_NO_NIGHT.id);
  });

  it("ignores ?from=<plan> when the referenced plan belongs to a different route", async () => {
    const { body } = await savePlan();

    const mismatched = await fetchPage(`/routes/west-highland-way/plan?from=${body.id}`);

    expect(mismatched.response.status).toBe(200);
    expect(mismatched.response.headers.get("Cache-Control")).toMatch(/public, max-age=\d+/);
    const mismatchedData = await (await fetchFromSite(`/routes/west-highland-way/plan.data?from=${body.id}`)).text();
    expect(mismatchedData).not.toContain(STARRED_FOR_NIGHT_2.id);
  });

  it("is not found for an unknown or malformed ID", async () => {
    expect((await fetchPage("/plans/AAAAAAAAAAAAAAAAAAAAAA")).response.status).toBe(404);
    expect((await fetchPage("/plans/not-a-plan")).response.status).toBe(404);
  });
});
