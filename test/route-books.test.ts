import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";

import { attributesOf, textOf, textsOf } from "./support/html";
import { insertBook } from "./support/route-books";
import { seedRouteId } from "./support/routes";
import { fetchFromSite, fetchWithoutFollowing, SITE } from "./support/site";

async function fetchPublicPage(path: string) {
  const response = await fetchWithoutFollowing(path);
  return { response, html: await response.text() };
}

beforeEach(async () => {
  await env.CORE_DB.batch([
    env.CORE_DB.prepare("DELETE FROM route_books"),
    env.CORE_DB.prepare("DELETE FROM route_book_slug_aliases"),
    env.CORE_DB.prepare("DELETE FROM route_aliases WHERE old_id = 'osm:relation:900001'"),
  ]);
});

describe("the route books page", () => {
  it("lists published books in their order, with their area, route count and total distance", async () => {
    await insertBook({
      slug: "scottish-trails",
      title: "Scotland's Great Trails",
      area: "Scotland",
      position: 2,
      routes: [{ id: seedRouteId("west-highland-way") }, { id: seedRouteId("great-glen-way") }],
    });
    await insertBook({
      slug: "southern-downs",
      title: "Southern Downs",
      area: "England",
      position: 1,
      routes: [{ id: seedRouteId("south-downs-way") }],
    });
    await insertBook({ slug: "unfinished", title: "An unfinished book", status: "draft", position: 0 });

    const { response, html } = await fetchPublicPage("/books");

    expect(response.status).toBe(200);
    expect(await textsOf(html, '[aria-label="Route books"] li')).toEqual([
      "Southern Downs England · 1 route · 163.6 km",
      "Scotland's Great Trails Scotland · 2 routes · 276.8 km",
    ]);
    expect(await attributesOf(html, '[aria-label="Route books"] a', "href")).toEqual([
      "/books/southern-downs",
      "/books/scottish-trails",
    ]);
  });

  it("is linked from the header of every page", async () => {
    const { html } = await fetchPublicPage("/");

    expect(await attributesOf(html, "header nav a", "href")).toContain("/books");
  });
});

describe("a route book's page", () => {
  it("shows the book's title, area, intro and routes in order, each linked with its stats and note", async () => {
    await insertBook({
      slug: "long-walks",
      title: "Long Walks",
      area: "Great Britain",
      intro: "Three of the best.\n\nEach takes a week or two.",
      routes: [
        { id: seedRouteId("pennine-way"), note: "The first National Trail." },
        { id: seedRouteId("offas-dyke-path") },
        { id: seedRouteId("coast-to-coast") },
      ],
    });

    const { response, html } = await fetchPublicPage("/books/long-walks");

    expect(response.status).toBe(200);
    expect(await textOf(html, "article h2")).toBe("Long Walks");
    expect(await textOf(html, "article header p")).toBe("Great Britain · 3 routes · 1,002 km");
    expect(await textsOf(html, '[aria-label="About this book"] p')).toEqual([
      "Three of the best.",
      "Each takes a week or two.",
    ]);
    const routes = await textsOf(html, '[aria-label="Routes in this book"] > li');
    expect(routes).toHaveLength(3);
    expect(routes[0]).toMatch(/^Pennine Way 411\.9 km · 11,225 m ascent · \d+ days The first National Trail\.$/);
    expect(routes[1]).toMatch(/^Offa's Dyke Path 286\.3 km/);
    expect(routes[2]).toMatch(/^Coast to Coast/);
    expect(await attributesOf(html, '[aria-label="Routes in this book"] a', "href")).toEqual([
      "/routes/pennine-way",
      "/routes/offas-dyke-path",
      "/routes/coast-to-coast",
    ]);
    expect(await attributesOf(html, 'meta[name="description"]', "content")).toEqual(["Three of the best."]);
  });

  it("leaves out routes that have gone, or are no longer main routes, and follows routes recreated under a new ID", async () => {
    await env.CORE_DB.prepare(
      "INSERT INTO route_aliases (old_id, new_id, created_at) VALUES ('osm:relation:900001', ?, '2026-12-30T00:00:00Z')",
    )
      .bind(seedRouteId("cotswold-way"))
      .run();
    await insertBook({
      slug: "changed-routes",
      title: "Changed routes",
      routes: [
        { id: "osm:relation:1" },
        { id: seedRouteId("south-downs-way") },
        { id: seedRouteId("west-highland-way-milngavie-to-drymen") },
        { id: "osm:relation:900001" },
      ],
    });

    const { html } = await fetchPublicPage("/books/changed-routes");

    expect(await attributesOf(html, '[aria-label="Routes in this book"] a', "href")).toEqual([
      "/routes/south-downs-way",
      "/routes/cotswold-way",
    ]);
    expect(await textOf(html, "article header p")).toBe("2 routes · 328.8 km");
  });

  it("is a map page drawing its routes from the browsing overview's lines, which browsers keep for good", async () => {
    await insertBook({ slug: "mapped", title: "Mapped", routes: [{ id: seedRouteId("south-downs-way") }] });

    const { html } = await fetchPublicPage("/books/mapped");

    expect(await textOf(html, '[aria-label="Route panel"] article h2')).toBe("Mapped");
    expect(await attributesOf(html, '[data-testid="map"]', "data-testid")).toEqual(["map"]);
    const linesFile = html.match(/route-lines-[0-9a-f]{12}\.geojson/)?.[0];
    expect(linesFile).toBeTruthy();
    const linesResponse = await fetchFromSite(`/api/overview/${linesFile}`);
    expect(linesResponse.status).toBe(200);
    expect(linesResponse.headers.get("Cache-Control")).toBe("public, max-age=31536000, immutable");
  });

  it("shows the intro as text, never as HTML", async () => {
    await insertBook({
      slug: "mischief",
      title: "Mischief <b>managed</b>",
      intro:
        '<script>alert("intro")</script>\n\n<img src=x onerror="alert(1)"> & <a href="https://example.com">a link</a>',
      routes: [{ id: seedRouteId("south-downs-way"), note: "<em>noted</em>" }],
    });

    const { html } = await fetchPublicPage("/books/mischief");

    expect(html).not.toContain("<script>alert");
    expect(html).not.toContain("<img src=x");
    expect(html).not.toContain('<a href="https://example.com"');
    expect(html).not.toContain("<b>managed</b>");
    expect(html).not.toContain("<em>noted</em>");
    expect(await textsOf(html, '[aria-label="About this book"] p')).toEqual([
      '<script>alert("intro")</script>',
      '<img src=x onerror="alert(1)"> & <a href="https://example.com">a link</a>',
    ]);
  });

  it("is not found while it's a draft, or if there's no such book", async () => {
    await insertBook({ slug: "secret-draft", title: "Secret draft", status: "draft" });

    expect((await fetchPublicPage("/books/secret-draft")).response.status).toBe(404);
    expect((await fetchPublicPage("/books/no-such-book")).response.status).toBe(404);
  });

  it("redirects permanently from a slug it used to have", async () => {
    const bookId = await insertBook({ slug: "new-name", title: "Renamed book" });
    await env.CORE_DB.prepare(
      "INSERT INTO route_book_slug_aliases (old_slug, book_id, created_at) VALUES ('old-name', ?, '2026-12-30T00:00:00Z')",
    )
      .bind(bookId)
      .run();

    const { response } = await fetchPublicPage("/books/old-name?from=share");

    expect(response.status).toBe(301);
    expect(response.headers.get("location")).toBe(`${SITE}/books/new-name?from=share`);
  });

  it("returns 404 for an old slug once the book is turned back into a draft", async () => {
    const bookId = await insertBook({ slug: "unpublished-book", title: "Unpublished book", status: "draft" });
    await env.CORE_DB.prepare(
      "INSERT INTO route_book_slug_aliases (old_slug, book_id, created_at) VALUES ('former-published-slug', ?, '2026-12-30T00:00:00Z')",
    )
      .bind(bookId)
      .run();

    const { response } = await fetchPublicPage("/books/former-published-slug");

    expect(response.status).toBe(404);
  });
});
