import { describe, expect, it } from "vitest";

import { attributeOf, attributesOf, textOf } from "./support/html";
import { fetchPage } from "./support/site";

function listedRoutesIn(html: string): Promise<(string | null)[]> {
  return attributesOf(html, 'ul[aria-label="Routes"] a', "href");
}

describe("home page", () => {
  it("is server-rendered with the app name, the map and the route panel", async () => {
    const { response, html } = await fetchPage("/");

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/html");
    expect(await textOf(html, "title")).toBe("Hiking: find and plan hikes");
    expect(await textOf(html, "h1")).toBe("Hiking");
    expect(await attributeOf(html, '[data-testid="map"]', "data-testid")).toBe("map");
    expect(await attributeOf(html, 'input[placeholder="Search routes by name"]', "placeholder")).toBe(
      "Search routes by name",
    );
  });

  it("lists the routes, linking to their pages, before any JavaScript runs", async () => {
    const { html } = await fetchPage("/");

    expect(await listedRoutesIn(html)).toContain("/routes/south-downs-way");
    expect(await textOf(html, 'ul[aria-label="Routes"]')).toContain("163.6 km · 3,929 m ascent · 7 days");
  });

  it("searches by route name from the query string", async () => {
    const { html } = await fetchPage("/?q=great+glen");

    expect(await listedRoutesIn(html)).toEqual(["/routes/great-glen-way"]);
    expect(await textOf(html, '[aria-label="Route panel"]')).toContain("1 route matching your search");
  });

  it("narrows the list with the filters in the query string", async () => {
    const { html } = await fetchPage("/?maxKm=150&loop=false");

    expect(await listedRoutesIn(html)).toEqual(["/routes/great-glen-way", "/routes/hadrians-wall-path"]);
    expect(await textOf(html, '[aria-label="Route panel"]')).toContain("2 routes");
  });
});

describe("unknown pages", () => {
  it("respond with a 404 page", async () => {
    const { response, html } = await fetchPage("/no-such-page");

    expect(response.status).toBe(404);
    expect(await textOf(html, "main")).toContain("Page not found");
  });
});
