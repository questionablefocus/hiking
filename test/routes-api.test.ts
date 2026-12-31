import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it } from "vitest";

import type { RouteDetail, RouteSummary } from "~/lib/route-data";

import { fixtureRoute, insertRoutes } from "./support/routes";
import { fetchFromSite } from "./support/site";

const SUSSEX = "-1.4,50.7,0.4,51.1";

const FIXTURE_ROUTE_IDS = [
  "osm:relation:2163573",
  "osm:relation:900100",
  "osm:relation:900101",
  "osm:relation:900102",
  "osm:relation:900010",
];

async function listRoutes(query: string) {
  const response = await fetchFromSite(`/api/routes?${query}`);
  const body = await response.json<{ routes: RouteSummary[]; error?: string }>();
  return { response, body, slugs: body.routes?.map((route) => route.slug) };
}

async function fetchRoute(slug: string) {
  const response = await fetchFromSite(`/api/routes/${slug}`);
  return { response, body: await response.json<{ route: RouteDetail; error?: string }>() };
}

async function listedSlugs(query: string): Promise<string[]> {
  const response = await fetchFromSite(`/api/routes${query}`);
  return (await response.json<{ routes: { slug: string }[] }>()).routes.map((route) => route.slug).toSorted();
}

afterEach(async () => {
  await env.CORE_DB.prepare(`DELETE FROM routes WHERE id IN (${FIXTURE_ROUTE_IDS.map(() => "?").join(", ")})`)
    .bind(...FIXTURE_ROUTE_IDS)
    .run();
});

describe("GET /api/routes", () => {
  it("finds the South Downs Way by name, with its distance, ascent and walking time", async () => {
    const { response, body } = await listRoutes("q=south downs");

    expect(response.status).toBe(200);
    expect(body.routes).toHaveLength(1);
    expect(body.routes[0]).toMatchObject({
      slug: "south-downs-way",
      name: "South Downs Way",
      kind: "route",
      distanceM: 163575,
      ascentM: 3929,
      roundtrip: false,
    });
    expect(body.routes[0].walkingSeconds! / 3600).toBeCloseTo(35.8, 0);
  });

  it("includes walking times for every route in a long list at once, stages too", async () => {
    const { response, body } = await listRoutes("kind=stage&limit=50");

    expect(response.status).toBe(200);
    expect(body.routes).toHaveLength(50);
    expect(body.routes.every((route) => route.walkingSeconds !== null && route.walkingSeconds > 0)).toBe(true);
  });

  it("matches the start of each word, in any case, and ignores punctuation", async () => {
    expect((await listRoutes("q=WEST high")).slugs).toEqual(["west-highland-way"]);
    expect((await listRoutes(`q=${encodeURIComponent(`offa's "dyke`)}`)).slugs).toEqual(["offas-dyke-path"]);
    expect((await listRoutes("q=SWCP")).slugs).toEqual(["south-west-coast-path"]);
  });

  it("finds a route by its local name as well as the name it shows", async () => {
    await insertRoutes([
      fixtureRoute({
        id: "osm:relation:2163573",
        slug: "camino-frances",
        name: "Camino Francés",
        local_name: "Camiño Francés",
      }),
    ]);

    expect((await listRoutes("q=camiño")).slugs).toContain("camino-frances");
    expect((await listRoutes("q=camino frances")).slugs).toContain("camino-frances");
  });

  it("leaves main routes shorter than 8 km out of search, while their stages and pages stay", async () => {
    await insertRoutes([
      fixtureRoute({ id: "osm:relation:900100", slug: "tiny-trail", name: "Tiny Trail", distance_m: 7999 }),
      fixtureRoute({ id: "osm:relation:900101", slug: "eight-km-trail", name: "Eight Km Trail", distance_m: 8000 }),
      fixtureRoute({
        id: "osm:relation:900102",
        slug: "eight-km-trail-short-stage",
        name: "Eight Km Trail Short Stage",
        kind: "stage",
        parent_id: "osm:relation:900101",
        position: 0,
        distance_m: 500,
      }),
    ]);

    expect((await listRoutes("q=tiny trail")).slugs).toEqual([]);
    expect((await listRoutes("q=eight km trail")).slugs).toEqual(["eight-km-trail"]);
    expect((await listRoutes("q=eight km trail short&kind=stage")).slugs).toEqual(["eight-km-trail-short-stage"]);
    expect((await fetchRoute("tiny-trail")).response.status).toBe(200);
  });

  it("finds nothing for a name no route has", async () => {
    expect((await listRoutes("q=pacific crest")).slugs).toEqual([]);
  });

  it("lists only the routes in the map view, so a view of Sussex leaves out Scotland", async () => {
    const { slugs } = await listRoutes(`bbox=${SUSSEX}`);

    expect(slugs).toContain("south-downs-way");
    expect(slugs).not.toContain("west-highland-way");
    expect(slugs).not.toContain("great-glen-way");
  });

  it("filters by distance in kilometres and by total ascent in metres", async () => {
    expect((await listRoutes("minKm=200&maxKm=500")).slugs).toEqual([
      "coast-to-coast",
      "offas-dyke-path",
      "pennine-way",
    ]);
    expect((await listRoutes("maxAscent=3000")).slugs).toEqual(["great-glen-way", "hadrians-wall-path"]);
  });

  it("filters loops from linear routes", async () => {
    await insertRoutes([fixtureRoute({ id: "osm:relation:900010", slug: "a-loop", name: "A Loop", roundtrip: 1 })]);

    expect((await listRoutes("loop=true")).slugs).toEqual(["a-loop"]);
    expect((await listRoutes("loop=false")).slugs).not.toContain("a-loop");
  });

  it("lists main routes only, unless stages or variants are asked for", async () => {
    expect((await listRoutes("q=west highland")).slugs).toEqual(["west-highland-way"]);
    expect((await listRoutes("q=west highland&kind=stage")).slugs).toHaveLength(8);
    expect((await listRoutes("q=west highland&kind=variant")).slugs).toHaveLength(2);
  });

  it("lets browsers reuse the list for a few minutes", async () => {
    const { response } = await listRoutes("q=south downs");

    expect(response.headers.get("cache-control")).toMatch(/public, max-age=\d+/);
  });

  it("caps very long name queries so FTS5 stays fast and never errors", async () => {
    const longQuery = Array.from({ length: 40 }, (_, index) => `word${index}`).join(" ");
    const { response, slugs } = await listRoutes(`q=${encodeURIComponent(longQuery)}`);

    expect(response.status).toBe(200);
    expect(slugs).toEqual([]);
  });

  it("ignores whitespace-only numeric filters rather than treating them as 0", async () => {
    const all = await listedSlugs("");
    const withSpaces = await listedSlugs("?minKm=%20&maxKm=%20");

    expect(withSpaces).toEqual(all);
  });

  it.each([
    "bbox=1,2,3",
    "bbox=,,,",
    "bbox=200,0,210,10",
    "bbox=-190,0,-181,10",
    "bbox=2,50,1,51",
    "minKm=-1",
    "maxAscent=lots",
    "loop=maybe",
    "kind=trail",
    "limit=0",
  ])("rejects a malformed filter (%s)", async (query) => {
    const { response, body } = await listRoutes(query);

    expect(response.status).toBe(400);
    expect(body.error).toBeTruthy();
  });

  it("narrows routes to national or regional trails, which between them are all the routes", async () => {
    const national = await listedSlugs("?network=national");
    const regional = await listedSlugs("?network=regional");

    expect(national).toContain("south-downs-way");
    expect(regional).not.toContain("south-downs-way");
    expect([...national, ...regional].toSorted()).toEqual(await listedSlugs(""));
    expect((await fetchFromSite("/api/routes?network=sideways")).status).toBe(400);
  });
});

describe("GET /api/routes/:slug", () => {
  it("returns a route with everything its page shows, including its walking time", async () => {
    const { response, body } = await fetchRoute("south-downs-way");

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toMatch(/public, max-age=\d+/);
    expect(body.route).toMatchObject({
      slug: "south-downs-way",
      name: "South Downs Way",
      distanceM: 163575,
      ascentM: 3929,
      descentM: 3908,
      distanceOfficialM: 160000,
      minEleM: 0,
      maxEleM: 246,
      countries: ["gb"],
      parent: null,
      stages: [],
    });
    expect(body.route.walkingSeconds! / 3600).toBeCloseTo(35.8, 0);
  });

  it("lists a route's stages in walking order (each with its walking time) and its variants", async () => {
    const { route } = (await fetchRoute("west-highland-way")).body;

    expect(route.stages.map((stage) => stage.slug)).toEqual([
      "west-highland-way-milngavie-to-drymen",
      "west-highland-way-drymen-to-rowardennan",
      "west-highland-way-rowardennan-to-inverarnan",
      "west-highland-way-inverarnan-to-tyndrum",
      "west-highland-way-tyndrum-to-inveroran",
      "west-highland-way-inveroran-to-kingshouse",
      "west-highland-way-kingshouse-to-kinlochleven",
      "west-highland-way-kinlochleven-to-fort-william",
    ]);
    expect(route.stages.every((stage) => stage.walkingSeconds !== null && stage.walkingSeconds > 0)).toBe(true);
    expect(route.variants.map((variant) => variant.slug)).toEqual([
      "west-highland-way-altenatives",
      "west-highland-way-high-route-to-fort-william",
    ]);
  });

  it("links a stage back to its route", async () => {
    const { route } = (await fetchRoute("west-highland-way-milngavie-to-drymen")).body;

    expect(route.kind).toBe("stage");
    expect(route.parent).toEqual({ slug: "west-highland-way", name: "West Highland Way", parent: null });
  });

  it("responds 404 for a route that doesn't exist", async () => {
    const { response } = await fetchRoute("no-such-route");

    expect(response.status).toBe(404);
  });
});
