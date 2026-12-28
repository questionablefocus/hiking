import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

import type { RouteDetail, RouteSummary } from "~/lib/route-data";

import { fixtureRoute, insertRoutes, seedRoute } from "./support/routes";

const SUSSEX = "-1.4,50.7,0.4,51.1";

async function listRoutes(query: string) {
  const response = await exports.default.fetch(`https://hiking.test/api/routes?${query}`);
  const body = await response.json<{ routes: RouteSummary[]; error?: string }>();
  return { response, body, slugs: body.routes?.map((route) => route.slug) };
}

async function fetchRoute(slug: string) {
  const response = await exports.default.fetch(`https://hiking.test/api/routes/${slug}`);
  return { response, body: await response.json<{ route: RouteDetail; error?: string }>() };
}

async function insertWestHighlandWayStagesAndVariant() {
  const westHighlandWay = seedRoute("west-highland-way");
  await insertRoutes([
    fixtureRoute({
      id: "osm:relation:900002",
      slug: "west-highland-way-drymen-to-rowardennan",
      name: "West Highland Way: Drymen to Rowardennan",
      kind: "stage",
      parent_id: westHighlandWay.id,
      position: 1,
      distance_m: 24000,
    }),
    fixtureRoute({
      id: "osm:relation:900001",
      slug: "west-highland-way-milngavie-to-drymen",
      name: "West Highland Way: Milngavie to Drymen",
      kind: "stage",
      parent_id: westHighlandWay.id,
      position: 0,
      distance_m: 19000,
    }),
    fixtureRoute({
      id: "osm:relation:900003",
      slug: "west-highland-way-glen-nevis-alternative",
      name: "West Highland Way: Glen Nevis alternative",
      kind: "variant",
      parent_id: westHighlandWay.id,
      distance_m: 6000,
    }),
  ]);
}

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
      ascentM: 3964,
      roundtrip: false,
    });
    expect(body.routes[0].walkingSeconds! / 3600).toBeCloseTo(35.8, 0);
  });

  it("matches the start of each word, in any case, and ignores punctuation", async () => {
    expect((await listRoutes("q=WEST high")).slugs).toEqual(["west-highland-way"]);
    expect((await listRoutes(`q=${encodeURIComponent(`offa's "dyke`)}`)).slugs).toEqual(["offas-dyke-path"]);
    expect((await listRoutes("q=SWCP")).slugs).toEqual(["south-west-coast-path"]);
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
    await insertRoutes([fixtureRoute({ id: "osm:relation:900010", slug: "a-loop", name: "A Loop", roundtrip: true })]);

    expect((await listRoutes("loop=true")).slugs).toEqual(["a-loop"]);
    expect((await listRoutes("loop=false")).slugs).not.toContain("a-loop");
  });

  it("lists main routes only, unless stages or variants are asked for", async () => {
    await insertWestHighlandWayStagesAndVariant();

    expect((await listRoutes("q=west highland")).slugs).toEqual(["west-highland-way"]);
    expect((await listRoutes("q=west highland&kind=stage")).slugs).toHaveLength(2);
    expect((await listRoutes("q=west highland&kind=variant")).slugs).toEqual([
      "west-highland-way-glen-nevis-alternative",
    ]);
  });

  it("lets browsers reuse the list for a few minutes", async () => {
    const { response } = await listRoutes("q=south downs");

    expect(response.headers.get("cache-control")).toMatch(/public, max-age=\d+/);
  });

  it.each(["bbox=1,2,3", "bbox=2,50,1,51", "minKm=-1", "maxAscent=lots", "loop=maybe", "kind=trail", "limit=0"])(
    "rejects a malformed filter (%s)",
    async (query) => {
      const { response, body } = await listRoutes(query);

      expect(response.status).toBe(400);
      expect(body.error).toBeTruthy();
    },
  );
});

describe("GET /api/routes/:slug", () => {
  it("returns a route with everything its page shows", async () => {
    const { response, body } = await fetchRoute("south-downs-way");

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toMatch(/public, max-age=\d+/);
    expect(body.route).toMatchObject({
      slug: "south-downs-way",
      name: "South Downs Way",
      distanceM: 163575,
      ascentM: 3964,
      descentM: 3940,
      minEleM: 0,
      maxEleM: 246,
      countries: ["gb"],
      parent: null,
      stages: [],
      variants: [],
    });
  });

  it("lists a route's stages in walking order and its variants", async () => {
    await insertWestHighlandWayStagesAndVariant();

    const { route } = (await fetchRoute("west-highland-way")).body;

    expect(route.stages.map((stage) => stage.name)).toEqual([
      "West Highland Way: Milngavie to Drymen",
      "West Highland Way: Drymen to Rowardennan",
    ]);
    expect(route.variants.map((variant) => variant.slug)).toEqual(["west-highland-way-glen-nevis-alternative"]);
  });

  it("links a stage back to its route", async () => {
    await insertWestHighlandWayStagesAndVariant();

    const { route } = (await fetchRoute("west-highland-way-milngavie-to-drymen")).body;

    expect(route.kind).toBe("stage");
    expect(route.parent).toEqual({ slug: "west-highland-way", name: "West Highland Way" });
  });

  it("responds 404 for a route that doesn't exist", async () => {
    const { response } = await fetchRoute("no-such-route");

    expect(response.status).toBe(404);
  });
});
