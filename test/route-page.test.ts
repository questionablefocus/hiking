import { env, exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

import { attributesOf, textsOf } from "./support/html";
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
  it("shows the route's common name, with OSM's name in the local language under it", async () => {
    await insertRoutes([
      fixtureRoute({
        id: "osm:relation:2163573",
        slug: "camino-frances",
        name: "Camino Francés",
        local_name: "Camiño Francés",
      }),
    ]);

    const { html } = await fetchRoutePage("camino-frances");

    expect(await textOf(html, "h2")).toBe("Camino Francés");
    expect(await textOf(html, "header")).toContain("Camiño Francés");
  });

  it("is server-rendered with the route's stats", async () => {
    const { response, html } = await fetchRoutePage("south-downs-way");

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toMatch(/public, max-age=\d+/);
    expect(await textOf(html, "h2")).toBe("South Downs Way");
    expect(await textOf(html, '[aria-label="Route stats"] dl')).toBe("Distance163.6 kmDays7Ascent3,929 m");
    const moreStats = await textOf(html, '[aria-label="More route stats"]');
    expect(moreStats).toContain("Recommended7 days, about 23.4 km a day");
    expect(moreStats).toContain("Walking timeabout 36 h");
    expect(moreStats).toContain("Descent3,908 m");
    expect(moreStats).toContain("Highest point246 m");
    expect(moreStats).toContain("Lowest point0 m");
  });

  it("shows a day route's walking time instead of a number of days, as do the stages of a route", async () => {
    const stagePage = await fetchRoutePage("west-highland-way-milngavie-to-drymen");
    expect(await textOf(stagePage.html, '[aria-label="Route stats"] dl')).toMatch(/Walking time\d h( \d+ min)?Ascent/);
    expect(await textOf(stagePage.html, '[aria-label="More route stats"]')).toMatch(
      /Walking timeabout \d h( \d+ min)?, without breaks/,
    );

    const stages = await textOf((await fetchRoutePage("west-highland-way")).html, '[aria-label="Stages"]');
    expect(stages).toMatch(/about \d h/);
    expect(stages).not.toContain("days");
  });

  it("puts one next step first: planning a multi-day route, with the GPX beside it, or a day walk's GPX", async () => {
    const multiDay = (await fetchRoutePage("south-downs-way")).html;
    const dayWalk = (await fetchRoutePage("west-highland-way-milngavie-to-drymen")).html;

    expect(await textsOf(multiDay, '[aria-label="Next step"] a')).toEqual(["Plan a trip", "GPX"]);
    expect(await attributeOf(multiDay, 'a[aria-label="Download GPX"]', "href")).toBe("/api/routes/south-downs-way/gpx");
    expect(await textsOf(dayWalk, '[aria-label="Next step"] a')).toEqual(["Download GPX"]);
  });

  it("folds everything after the elevation profile away, closed, saying how many stages and alternatives", async () => {
    const southDowns = (await fetchRoutePage("south-downs-way")).html;
    const westHighland = (await fetchRoutePage("west-highland-way")).html;

    expect(await textsOf(southDowns, "details > summary")).toEqual([
      "More about the route ›",
      "Difficulty and surface ›",
      "Alternatives and links 1 ›",
      "Links and data ›",
    ]);
    expect(await textsOf(westHighland, "article details > summary")).toContain("Stages 8 ›");
    expect(await attributesOf(southDowns, "details", "open")).toEqual([null, null, null, null]);
  });

  it("has a title, description and Open Graph tags for link previews", async () => {
    const { html } = await fetchRoutePage("south-downs-way");

    expect(await textOf(html, "title")).toBe("South Downs Way · Hiking");
    const description = "South Downs Way: 163.6 km hiking route, 3,929 m of ascent, 7 days (about 36 h of walking).";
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

  it("says how fresh the data is, before any import has been recorded", async () => {
    await env.CORE_DB.exec("DELETE FROM import_runs");

    const { html } = await fetchRoutePage("west-highland-way");

    expect(await textOf(html, "article")).toContain(
      "Route data last edited on OpenStreetMap on 13 December 2026, imported 28 December 2026.",
    );
  });

  it("names the extract the route data was built from, once an import has been recorded", async () => {
    await env.CORE_DB.prepare(
      `INSERT INTO import_runs (dataset, source, source_timestamp, started_at, finished_at, row_count, status)
       VALUES ('routes', 'geofabrik:europe/united-kingdom', '2026-12-27T21:21:02Z', '2026-12-28T16:30:00Z', '2026-12-28T16:40:11Z', 99, 'succeeded')`,
    ).run();

    const { html } = await fetchRoutePage("west-highland-way");

    expect(await textOf(html, "article")).toContain(
      "Route data last edited on OpenStreetMap on 13 December 2026, built from the Geofabrik europe/united-kingdom extract dated 27 December 2026, imported 28 December 2026.",
    );
  });

  it("names the extracts of the import that wrote the route, even after another config's import ran", async () => {
    // The seed rows were imported by a UK run that started at 2026-12-28T16:22:34Z; the routes abroad ran later.
    await env.CORE_DB.prepare(
      `INSERT INTO import_runs (dataset, source, source_timestamp, started_at, finished_at, row_count, status) VALUES
       ('routes', 'geofabrik:europe/united-kingdom', '2026-12-27T21:21:02Z', '2026-12-28T16:22:34Z', '2026-12-28T16:40:11Z', 99, 'succeeded'),
       ('routes', 'geofabrik:europe/portugal + geofabrik:europe/spain/galicia', '2026-12-29T21:00:00Z', '2026-12-30T05:17:00Z', '2026-12-30T05:30:00Z', 160, 'succeeded')`,
    ).run();

    const { html } = await fetchRoutePage("west-highland-way");

    expect(await textOf(html, "article")).toContain(
      "built from the Geofabrik europe/united-kingdom extract dated 27 December 2026, imported 28 December 2026.",
    );
  });

  it("shows the official distance when it differs from the measured one", async () => {
    // Official 154 km against 153.6 km measured: the same, give or take. Official 160 km against 163.6 km: not.
    expect(await textOf((await fetchRoutePage("west-highland-way")).html, "dl")).not.toContain("Official distance");
    expect(await textOf((await fetchRoutePage("south-downs-way")).html, "dl")).toContain("Official distance160.0 km");
  });

  it("breaks down difficulty and surface by share of the route's length, in plain English", async () => {
    await insertRoutes([
      {
        ...seedRoute("pennine-way"),
        sac_scale_share: JSON.stringify({ hiking: 70.4, mountain_hiking: 20.1, unknown: 9.2, alpine_hiking: 0.3 }),
        surface_share: JSON.stringify({ ground: 55, fine_gravel: 25, asphalt: 20 }),
      },
    ]);

    const { html } = await fetchRoutePage("pennine-way");

    expect(await textOf(html, '[aria-label="Difficulty"]')).toBe(
      "DifficultyEasy walking (T1)70%Mountain walking (T2)20%Not recorded9%",
    );
    expect(await textOf(html, '[aria-label="Surface"]')).toBe("SurfaceGround55%Fine gravel25%Asphalt20%");
  });

  it("leaves out a breakdown when the tag isn't recorded for more than half of the route", async () => {
    await insertRoutes([
      {
        ...seedRoute("pennine-way"),
        sac_scale_share: JSON.stringify({ unknown: 50.1, hiking: 49.9 }),
        surface_share: JSON.stringify({ unknown: 50, ground: 30, grass: 20 }),
      },
    ]);

    const { html } = await fetchRoutePage("pennine-way");

    expect(await textOf(html, '[aria-label="Difficulty"]')).toBe("");
    expect(await textOf(html, '[aria-label="Surface"]')).toBe("SurfaceNot recorded50%Ground30%Grass20%");
  });

  it("keeps the unrecorded share as its own row when the rest is grouped as Other", async () => {
    await insertRoutes([
      {
        ...seedRoute("pennine-way"),
        surface_share: JSON.stringify({
          asphalt: 30,
          unknown: 20,
          grass: 15,
          ground: 10,
          gravel: 9,
          dirt: 8,
          rock: 5,
          sand: 3,
        }),
      },
    ]);

    const { html } = await fetchRoutePage("pennine-way");

    expect(await textOf(html, '[aria-label="Surface"]')).toBe(
      "SurfaceAsphalt30%Not recorded20%Grass15%Ground10%Gravel9%Dirt8%Other8%",
    );
  });

  it("lists a route's stages in walking order and its alternatives and links, and links each back to its route", async () => {
    const routePage = await fetchRoutePage("west-highland-way");
    expect(await textOf(routePage.html, '[aria-label="Stages"]')).toMatch(
      /^West Highland Way \(Milngavie to Drymen\).*West Highland Way \(Drymen to Rowardennan\).*West Highland Way \(Kinlochleven to Fort William\)/,
    );
    expect(await textOf(routePage.html, '[aria-label="Alternatives and links"]')).toMatch(
      /West Highland Way \(High Route to Fort William\)2\.9 km · 72 m ascent · about 39 min/,
    );

    const stagePage = await fetchRoutePage("west-highland-way-milngavie-to-drymen");
    expect(await textOf(stagePage.html, "article header")).toContain("Part of West Highland Way");
    const variantPage = await fetchRoutePage("west-highland-way-high-route-to-fort-william");
    expect(await textOf(variantPage.html, "article header")).toContain("Part of West Highland Way");
  });

  it("shows sections inside a stage behind a disclosure, and a section's page links to the stage and its route", async () => {
    await insertRoutes([
      fixtureRoute({
        id: "osm:relation:900001",
        slug: "west-highland-way-mugdock-wood",
        name: "West Highland Way (Mugdock Wood)",
        kind: "stage",
        parent_id: "osm:relation:19772649", // West Highland Way (Milngavie to Drymen)
        position: 0,
      }),
    ]);

    const routePage = await fetchRoutePage("west-highland-way");
    const stages = await textOf(routePage.html, '[aria-label="Stages"]');
    expect(stages).toMatch(/^West Highland Way \(Milngavie to Drymen\).*1 section.*West Highland Way \(Mugdock Wood\)/);
    expect(await attributeOf(routePage.html, '[aria-label="Stages"] details a', "href")).toBe(
      "/routes/west-highland-way-mugdock-wood",
    );

    const stagePage = await fetchRoutePage("west-highland-way-milngavie-to-drymen");
    expect(await textOf(stagePage.html, '[aria-label="Sections"]')).toContain("West Highland Way (Mugdock Wood)");

    const sectionPage = await fetchRoutePage("west-highland-way-mugdock-wood");
    expect(await textOf(sectionPage.html, "article header")).toContain(
      "Part of West Highland Way › West Highland Way (Milngavie to Drymen)",
    );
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
