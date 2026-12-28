import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

async function fetchHomePage(query = "") {
  const response = await exports.default.fetch(`https://hiking.test/${query}`);
  return { response, html: await response.text() };
}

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

async function checkedDistanceUnitsIn(html: string): Promise<string[]> {
  const checkedUnits: string[] = [];
  await new HTMLRewriter()
    .on('input[name="distance-units"][checked]', {
      element(input) {
        checkedUnits.push(input.getAttribute("value") ?? "");
      },
    })
    .transform(new Response(html))
    .text();
  return checkedUnits;
}

describe("home page", () => {
  it("is server-rendered with the app name, the map and the route panel", async () => {
    const { response, html } = await fetchHomePage();

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/html");
    expect(html).toContain("<title>Hiking: find and plan hikes</title>");
    expect(html).toMatch(/<h1[^>]*>Hiking<\/h1>/);
    expect(html).toContain('data-testid="map"');
    expect(html).toContain('placeholder="Search routes by name"');
  });

  it("lists the routes, linking to their pages, before any JavaScript runs", async () => {
    const { html } = await fetchHomePage();

    expect(await listedRoutesIn(html)).toContain("/routes/south-downs-way");
    expect(html).toContain("163.6 km · 3,964 m ascent · about 36 h");
  });

  it("searches by route name from the query string, wherever the map is", async () => {
    const { html } = await fetchHomePage("?q=great+glen&bbox=-1.4,50.7,0.4,51.1");

    expect(await listedRoutesIn(html)).toEqual(["/routes/great-glen-way"]);
    expect(html).toContain("1 route matching your search");
  });

  it("lists only routes in the map view, narrowed by the filters", async () => {
    const { html } = await fetchHomePage("?bbox=-6,49.9,1.8,58&maxKm=150&loop=false");

    expect(await listedRoutesIn(html)).toEqual(["/routes/great-glen-way", "/routes/hadrians-wall-path"]);
    expect(html).toContain("2 routes in this area");
  });

  it("credits the elevation data next to the ascent figures", async () => {
    const { html } = await fetchHomePage();

    expect(html).toContain("Elevation produced using Copernicus WorldDEM-30");
  });

  it("uses kilometres until the visitor chooses otherwise", async () => {
    const { html } = await fetchHomePage();

    expect(await checkedDistanceUnitsIn(html)).toEqual(["km"]);
  });
});

describe("unknown pages", () => {
  it("respond with a 404 page", async () => {
    const response = await exports.default.fetch("https://hiking.test/no-such-page");

    expect(response.status).toBe(404);
    expect(await response.text()).toContain("Page not found");
  });
});
