import { env, exports } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";

import type { OverviewRoute } from "~/lib/route-overview";

const ROUTES_FILE = "routes-0123456789ab.json";
const LINES_FILE = "route-lines-0123456789ab.geojson";

function overviewRoute(slug: string, name: string, network: string): OverviewRoute {
  return {
    slug,
    name,
    ref: null,
    network,
    countries: ["gb"],
    distanceM: 20_000,
    ascentM: 300,
    descentM: 300,
    roundtrip: false,
    bbox: [-2, 53, -1.9, 53.1],
    walkingSeconds: 18_000,
  };
}

const REGIONAL_ROUTES = Array.from({ length: 118 }, (_, index) =>
  overviewRoute(`regional-${index}`, `Aaa Regional ${String(index).padStart(3, "0")}`, "rwn"),
);
const ROUTES = [
  { ...overviewRoute("zed-trail", "Zed Trail", "nwn"), ref: "ZT", partNames: ["Section 03", "Hastings Link"] },
  overviewRoute("yew-path", "Yew Path", "iwn"),
  ...REGIONAL_ROUTES,
];

async function listedRoutesIn(html: string): Promise<string[]> {
  const routes: string[] = [];
  await new HTMLRewriter()
    .on('ul[aria-label="Routes"] a', {
      element(link) {
        routes.push(link.getAttribute("href") ?? "");
      },
    })
    .transform(new Response(html))
    .text();
  return routes;
}

async function fetchHomePage(query = "") {
  const response = await exports.default.fetch(`https://hiking.test/${query}`);
  return { response, html: await response.text() };
}

beforeAll(async () => {
  await env.ASSETS_BUCKET.put(`overview/${ROUTES_FILE}`, JSON.stringify(ROUTES));
  await env.ASSETS_BUCKET.put(`overview/${LINES_FILE}`, JSON.stringify({ type: "FeatureCollection", features: [] }));
  await env.ASSETS_BUCKET.put(
    "overview/current.json",
    JSON.stringify({ routes: `overview/${ROUTES_FILE}`, lines: `overview/${LINES_FILE}` }),
  );
});

describe("browsing the routes from the overview", () => {
  it("lists national and international trails first, then the rest by name, the first 50 before any JavaScript runs", async () => {
    const { html } = await fetchHomePage();
    const listed = await listedRoutesIn(html);

    expect(listed.slice(0, 3)).toEqual(["/routes/yew-path", "/routes/zed-trail", "/routes/regional-0"]);
    expect(listed).toHaveLength(50);
    expect(html).toContain("120 routes");
    expect(html).not.toContain("Show 50 more"); // it pages in the browser, once every route has arrived
  });

  it("narrows the list to national or regional trails", async () => {
    const national = await listedRoutesIn((await fetchHomePage("?network=national")).html);
    const { html: regionalHtml } = await fetchHomePage("?network=regional");

    expect(national).toEqual(["/routes/yew-path", "/routes/zed-trail"]);
    expect(regionalHtml).toContain("118 routes");
  });

  it("finds a route by the start of each word of its name, wherever it is", async () => {
    const { html } = await fetchHomePage("?q=reg+007");

    expect(await listedRoutesIn(html)).toEqual(["/routes/regional-7"]);
    expect(html).toContain("1 route matching your search");
  });
});

describe("searching by a route's parts", () => {
  it("finds a route by its name and one of its parts' names, saying which part", async () => {
    const { html } = await fetchHomePage("?q=zed+hastings");

    expect(await listedRoutesIn(html)).toEqual(["/routes/zed-trail"]);
    expect(html).toContain("matches Hastings Link");
  });

  it("finds a route by its ref and one of its parts' names too", async () => {
    const { html } = await fetchHomePage("?q=zt+section+03");

    expect(await listedRoutesIn(html)).toEqual(["/routes/zed-trail"]);
    expect(html).toContain("matches Section 03");
  });

  it("doesn't find a route by a part on a word too short to mean much", async () => {
    const { html } = await fetchHomePage("?q=li");

    expect(await listedRoutesIn(html)).toEqual([]);
  });

  it("needs no hint when the route's own name matches, and copes with routes that list no parts", async () => {
    const { html } = await fetchHomePage("?q=yew");

    expect(await listedRoutesIn(html)).toEqual(["/routes/yew-path"]);
    expect(html).not.toContain("matches ");
  });
});

describe("the overview's files", () => {
  it("are served for browsers to keep for good, since their names change with their content", async () => {
    const response = await exports.default.fetch(`https://hiking.test/api/overview/${ROUTES_FILE}`);

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
    expect(await response.json()).toHaveLength(120);
  });

  it("are not found by any other name, including internal walking-times files", async () => {
    const walkingTimesFile = "walking-times-0123456789ab.json";
    await env.ASSETS_BUCKET.put(`overview/${walkingTimesFile}`, "[]");
    for (const name of ["routes-0123456789ab.txt", "..%2Fcurrent.json", "routes-nothex.json", walkingTimesFile]) {
      // oxlint-disable-next-line no-await-in-loop -- a handful of requests, one after another
      const response = await exports.default.fetch(`https://hiking.test/api/overview/${name}`);
      expect(response.status).toBe(404);
      expect(response.headers.get("cache-control")).toBe("no-store");
    }
  });
});
