import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

import { fixtureRoute, insertRoutes, seedRoute } from "./support/routes";

async function fetchRoutePage(slug: string) {
  const response = await exports.default.fetch(`https://hiking.test/routes/${slug}`);
  return { response, html: await response.text() };
}

async function textOf(html: string, selector: string): Promise<string> {
  let text = "";
  await new HTMLRewriter()
    .on(selector, {
      text(chunk) {
        text += chunk.text;
      },
    })
    .transform(new Response(html))
    .text();
  return text.replaceAll("<!-- -->", "").replaceAll(/\s+/g, " ").trim();
}

async function attributeOf(html: string, selector: string, attribute: string): Promise<string | null> {
  let value: string | null = null;
  await new HTMLRewriter()
    .on(selector, {
      element(element) {
        value ??= element.getAttribute(attribute);
      },
    })
    .transform(new Response(html))
    .text();
  return value;
}

describe("route page", () => {
  it("is server-rendered with the route's stats", async () => {
    const { response, html } = await fetchRoutePage("south-downs-way");

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toMatch(/public, max-age=\d+/);
    expect(await textOf(html, "h2")).toBe("South Downs Way");
    const stats = await textOf(html, '[aria-label="Route stats"] dl');
    expect(stats).toContain("Distance163.6 km");
    expect(stats).toContain("Walking timeabout 36 h");
    expect(stats).toContain("Ascent3,964 m");
    expect(stats).toContain("Descent3,940 m");
    expect(stats).toContain("Highest point246 m");
    expect(stats).toContain("Lowest point0 m");
  });

  it("credits the elevation data next to the elevation figures", async () => {
    const { html } = await fetchRoutePage("south-downs-way");

    expect(await textOf(html, "article")).toContain(
      "Elevation produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved.",
    );
  });

  it("has a title, description and Open Graph tags for link previews", async () => {
    const { html } = await fetchRoutePage("south-downs-way");

    expect(await textOf(html, "title")).toBe("South Downs Way · Hiking");
    const description = "South Downs Way: 163.6 km hiking route, 3,964 m of ascent, about 36 h of walking.";
    expect(await attributeOf(html, 'meta[name="description"]', "content")).toContain(description);
    expect(await attributeOf(html, 'meta[property="og:title"]', "content")).toBe("South Downs Way");
    expect(await attributeOf(html, 'meta[property="og:description"]', "content")).toContain(description);
    expect(await attributeOf(html, 'meta[property="og:url"]', "content")).toBe(
      "https://hiking.test/routes/south-downs-way",
    );
  });

  it("links to the GPX download, the operator's website and the route on OpenStreetMap", async () => {
    const { html } = await fetchRoutePage("west-highland-way");

    expect(await attributeOf(html, "a[download]", "href")).toBe("/api/routes/west-highland-way/gpx");
    expect(await textOf(html, '[aria-label="Links"]')).toContain("Managed by West Highland Way Management Group");
    expect(await attributeOf(html, 'a[href="https://www.westhighlandway.org/"]', "href")).toBeTruthy();
    expect(await attributeOf(html, 'a[href="https://www.openstreetmap.org/relation/16287"]', "href")).toBeTruthy();
  });

  it("says how fresh the data is", async () => {
    const { html } = await fetchRoutePage("west-highland-way");

    expect(await textOf(html, "article")).toContain(
      "Route data last edited on OpenStreetMap on 13 December 2026, imported 28 December 2026.",
    );
  });

  it("shows the official distance when it differs from the measured one", async () => {
    await insertRoutes([{ ...seedRoute("west-highland-way"), distance_official_m: 154000 }]);
    expect(await textOf((await fetchRoutePage("west-highland-way")).html, "dl")).not.toContain("Official distance");

    await insertRoutes([{ ...seedRoute("west-highland-way"), distance_official_m: 151000 }]);
    expect(await textOf((await fetchRoutePage("west-highland-way")).html, "dl")).toContain(
      "Official distance 151.0 km",
    );
  });

  it("breaks down difficulty and surface by share of the route's length, in plain English", async () => {
    await insertRoutes([
      {
        ...seedRoute("pennine-way"),
        sac_scale_share: { hiking: 70.4, mountain_hiking: 20.1, unknown: 9.2, alpine_hiking: 0.3 },
        surface_share: { ground: 55, fine_gravel: 25, asphalt: 20 },
      },
    ]);

    const { html } = await fetchRoutePage("pennine-way");

    expect(await textOf(html, '[aria-label="Difficulty"]')).toBe(
      "DifficultyEasy walking (T1)70%Mountain walking (T2)20%Not recorded9%",
    );
    expect(await textOf(html, '[aria-label="Surface"]')).toBe("SurfaceGround55%Fine gravel25%Asphalt20%");
  });

  it("lists a route's stages in walking order, and links each stage back to its route", async () => {
    const westHighlandWay = seedRoute("west-highland-way");
    await insertRoutes([
      fixtureRoute({
        id: "osm:relation:900002",
        slug: "west-highland-way-drymen-to-rowardennan",
        name: "Drymen to Rowardennan",
        kind: "stage",
        parent_id: westHighlandWay.id,
        position: 1,
      }),
      fixtureRoute({
        id: "osm:relation:900001",
        slug: "west-highland-way-milngavie-to-drymen",
        name: "Milngavie to Drymen",
        kind: "stage",
        parent_id: westHighlandWay.id,
        position: 0,
      }),
    ]);

    const routePage = await fetchRoutePage("west-highland-way");
    expect(await textOf(routePage.html, '[aria-label="Stages"]')).toMatch(
      /^Milngavie to Drymen.*Drymen to Rowardennan/,
    );

    const stagePage = await fetchRoutePage("west-highland-way-milngavie-to-drymen");
    expect(await textOf(stagePage.html, "article header")).toContain("A stage of West Highland Way");
  });

  it("doesn't link to a website that isn't a web address", async () => {
    await insertRoutes([{ ...seedRoute("west-highland-way"), website: "javascript:alert(1)" }]);

    const { html } = await fetchRoutePage("west-highland-way");

    expect(await attributeOf(html, 'a[href^="javascript:"]', "href")).toBeNull();
    expect(await textOf(html, '[aria-label="Links"]')).not.toContain("Official website");
  });

  it("responds 404 for a route that doesn't exist, without letting it be cached", async () => {
    const { response, html } = await fetchRoutePage("no-such-route");

    expect(response.status).toBe(404);
    expect(response.headers.get("cache-control")).toBeNull();
    expect(html).toContain("Page not found");
  });
});
