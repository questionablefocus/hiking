import { env, exports } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";

import type { PlaceAlongRoute } from "~/lib/place-data";
import type { SavePlanRequest } from "~/lib/saved-plan";
import { evenDays, nightKmsOf, type StarredPlace, starredPlaceFrom, type TripInputs } from "~/lib/trip-plan";

import seedRoutes from "../fixtures/seed/routes/routes.json";
import { settingsForEveryTest } from "./support/site";

// Saving as anyone, after a Turnstile check, as production does until signing in goes live (PLAN A9). With signing in
// on, only a signed-in person can save: test/sign-in-to-plan.test.ts.
settingsForEveryTest({ AUTH_ISSUER: "" });

const TOKEN_THAT_PASSES = "a-human";
const southDownsWay = seedRoutes.find((route) => route.slug === "south-downs-way")!;
let requestToSave: SavePlanRequest;
let starredForNight2: StarredPlace;
let starredNearNoNight: StarredPlace;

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

function inHtml(text: string): string {
  return text.replaceAll("&", "&amp;").replaceAll("'", "&#x27;");
}

/** The page from the first `marker` on, up to the next list's end. */
function textAfter(html: string, marker: string): string {
  const start = html.indexOf(marker);
  return start === -1 ? "" : html.slice(start, html.indexOf("</ul>", start));
}

/** `count` walking days of equal length over the whole stretch, built here rather than by the planner. */
function equalDays({ fromKm, toKm }: TripInputs, count: number): TripInputs["days"] {
  return Array.from({ length: count }, (_, index) => ({ endKm: fromKm + ((toKm - fromKm) * (index + 1)) / count }));
}

function nearest(places: PlaceAlongRoute[], km: number): PlaceAlongRoute {
  return places.reduce((best, place) =>
    Math.abs(place.kmAlongRoute - km) < Math.abs(best.kmAlongRoute - km) ? place : best,
  );
}

/** A named place well away from every night's stop (more than 5 km from each, so never grouped under one). */
function farFromEveryNight(places: PlaceAlongRoute[], nightKms: number[]): PlaceAlongRoute {
  return places.find((place) => place.name && nightKms.every((km) => Math.abs(km - place.kmAlongRoute) > 5))!;
}

beforeAll(async () => {
  const response = await exports.default.fetch(
    "https://hiking.test/api/routes/south-downs-way/places?radius=2000&categories=pub",
  );
  const { places } = await response.json<{ places: PlaceAlongRoute[] }>();
  const stretch = { direction: "forward" as const, fromKm: 0, toKm: southDownsWay.distance_m / 1000 };
  const inputs: TripInputs = { ...stretch, days: evenDays(stretch, 7, [3]) };
  const nightKms = nightKmsOf(inputs.days);
  starredForNight2 = starredPlaceFrom(
    nearest(
      places.filter((place) => place.name),
      nightKms[1],
    ),
  );
  starredNearNoNight = starredPlaceFrom(farFromEveryNight(places, nightKms));
  requestToSave = {
    turnstileToken: TOKEN_THAT_PASSES,
    routeId: southDownsWay.id,
    inputs,
    starred: [starredForNight2, starredNearNoNight],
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
        inputs: { ...request.inputs, days: equalDays(request.inputs, 400) },
      }),
    ],
    ["a made-up place ID", (request) => ({ ...request, starred: [{ ...request.starred[0], id: "<script>" }] })],
    ["a place somewhere off the map", (request) => ({ ...request, starred: [{ ...request.starred[0], lat: 200 }] })],
    ["a place starred twice", (request) => ({ ...request, starred: [request.starred[0], request.starred[0]] })],
  ])("refuses a malformed plan (%s)", async (_case, malform) => {
    const response = await postPlan(malform(requestToSave));

    expect(response.status).toBe(400);
  });

  it("refuses a plan for a route that doesn't exist", async () => {
    expect((await savePlan({ routeId: "osm:relation:1" })).response.status).toBe(404);
  });

  it("refuses a plan that goes beyond the end of its route", async () => {
    const stretch = { direction: "forward" as const, fromKm: 15_000, toKm: 15_001 };

    const { response } = await savePlan({ inputs: { ...stretch, days: evenDays(stretch, 1) } });

    expect(response.status).toBe(400);
  });

  it("refuses anything far bigger than a plan, counting UTF-8 bytes as it streams", async () => {
    const response = await postPlan({ ...requestToSave, padding: "x".repeat(600 * 1024) });
    expect(response.status).toBe(413);

    // 200k three-byte characters fit in 512k UTF-16 code units, but exceed 512 KiB in UTF-8 bytes.
    const multiByteBody = JSON.stringify({ ...requestToSave, padding: "€".repeat(200 * 1024) });
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(multiByteBody));
        controller.close();
      },
    });
    const streamed = await exports.default.fetch("https://hiking.test/api/plans", {
      method: "POST",
      headers: { "Content-Type": "application/json", "CF-Connecting-IP": nextAddress() },
      body: stream,
    });
    expect(streamed.status).toBe(413);
  });

  it("answers 405 with Allow: POST for other write methods", async () => {
    const response = await exports.default.fetch("https://hiking.test/api/plans", { method: "PUT" });

    expect(response.status).toBe(405);
    expect(response.headers.get("Allow")).toBe("POST");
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
  it("shows the trip night by night, with each night's starred options, and tags for sharing", async () => {
    const { body } = await savePlan();

    const { response, html } = await fetchPage(`/plans/${body.id}`);

    expect(response.status).toBe(200);
    expect(html).toContain("<title>8-day trip on the South Downs Way · Hiking</title>");
    expect(html).toContain('<meta property="og:title" content="8-day trip on the South Downs Way"/>');
    expect(html).toContain(`<meta property="og:url" content="https://hiking.test/plans/${body.id}"/>`);
    expect(html).toMatch(/<meta name="description" content="163\.6 km in 8 days\. Places to consider: /);
    expect(html).toContain("Day 4: rest day");
    expect(textAfter(html, 'aria-label="Options for night 2"')).toContain(inHtml(starredForNight2.name!));
    expect(textAfter(html, 'aria-label="Other starred places"')).toContain(inHtml(starredNearNoNight.name!));
    expect(html).toContain(`href="/routes/south-downs-way/plan?from=${body.id}"`);
  });

  it("saves a whole long-distance trip: 200 walking days with five starred places a night", async () => {
    const inputs = { ...requestToSave.inputs, days: equalDays(requestToSave.inputs, 200) };
    const starred = nightKmsOf(inputs.days).flatMap((km, night) =>
      Array.from({ length: 5 }, (_, index) => ({
        ...starredForNight2,
        id: `osm:node:${9_000_000 + night * 5 + index}`,
        kmAlongRoute: km,
      })),
    );

    const { response, body } = await savePlan({ inputs, starred });

    expect(response.status).toBe(201);
    const { html } = await fetchPage(`/plans/${body.id}`);
    expect(html).toContain("<title>200-day trip on the South Downs Way · Hiking</title>");
    expect(html).toContain('aria-label="Day 200"');
  });

  it("lists every day's stretch and distance from the plan alone, and leaves the climb and time to the browser", async () => {
    const { body } = await savePlan();

    const { html } = await fetchPage(`/plans/${body.id}`);

    const firstDay = textAfter(html, 'aria-label="Day 1"');
    expect(firstDay).toContain("0.0 km to 23.4 km along the route");
    expect(firstDay).toContain("23.4 km · ↑ … · ↓ … · about …");
    expect(html).toContain("8 days · including 1 rest day · 163.6 km · about … walking");
  });

  it("is shown from the plan alone, even after its places have gone from the places data", async () => {
    const { body } = await savePlan();
    await env.PLACES_GB_DB.prepare("DELETE FROM places WHERE id = ?").bind(starredForNight2.id).run();

    const { html } = await fetchPage(`/plans/${body.id}`);

    expect(html).toContain(inHtml(starredForNight2.name!));
  });

  it("is not found for a plan saved by the first planner, which isn't shown any more", async () => {
    const id = "v1PlanFromBeforeA42xxx";
    await env.CORE_DB.prepare(
      `INSERT INTO plans (id, route_id, route_slug, version, plan, created_at, updated_at)
       VALUES (?, ?, 'south-downs-way', 1, '{"version":1}', '2026-12-28T18:00:00Z', '2026-12-28T18:00:00Z')`,
    )
      .bind(id, southDownsWay.id)
      .run();

    expect((await fetchPage(`/plans/${id}`)).response.status).toBe(404);
    expect((await fetchPage(`/routes/south-downs-way/plan?from=${id}`)).response.status).toBe(200);
  });

  it("still opens a saved plan after its route was recreated under a new OSM ID via route_aliases", async () => {
    const oldRouteId = "osm:relation:999888";
    await env.CORE_DB.prepare(
      "INSERT OR REPLACE INTO route_aliases (old_id, new_id, created_at) VALUES (?, ?, '2026-12-30T00:00:00Z')",
    )
      .bind(oldRouteId, southDownsWay.id)
      .run();

    const planId = "AliasedRoutePlanId1234";
    const storedPlan = {
      version: 2,
      route: { id: oldRouteId, slug: "south-downs-way", name: "South Downs Way" },
      inputs: requestToSave.inputs,
      starred: requestToSave.starred,
      createdAt: "2026-12-30T00:00:00Z",
      updatedAt: "2026-12-30T00:00:00Z",
    };
    await env.CORE_DB.prepare(
      `INSERT INTO plans (id, route_id, route_slug, version, plan, created_at, updated_at)
       VALUES (?, ?, 'south-downs-way', 2, ?, '2026-12-30T00:00:00Z', '2026-12-30T00:00:00Z')`,
    )
      .bind(planId, oldRouteId, JSON.stringify(storedPlan))
      .run();

    const { response, html } = await fetchPage(`/plans/${planId}`);
    expect(response.status).toBe(200);
    expect(html).toContain("South Downs Way");
  });

  it("is not found for an unknown or malformed ID", async () => {
    expect((await fetchPage("/plans/AAAAAAAAAAAAAAAAAAAAAA")).response.status).toBe(404);
    expect((await fetchPage("/plans/not-a-plan")).response.status).toBe(404);
  });
});
