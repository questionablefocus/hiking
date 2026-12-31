import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

import { CURRENT_BASEMAP_BUILD_KEY } from "~/lib/basemap-build";

import { CookieJar, fetchAs, signIn } from "./support/accounts";
import { submitAdminForm } from "./support/admin";
import { expireDataVersionCache } from "./support/cache";
import { attributesOf, textOf } from "./support/html";
import { recordImportRun } from "./support/import-runs";
import { insertBook } from "./support/route-books";
import { fetchPage, settingsForEveryTest } from "./support/site";

// The Worker tests run with the page cache off (vitest.config.ts); these are the cache's own.
settingsForEveryTest({ PAGE_CACHE: "on" });

async function fetchCachedPage(path: string) {
  const { response, html } = await fetchPage(path);
  return { response, body: html, cache: response.headers.get("X-Page-Cache") };
}

describe("pages served from the edge cache", () => {
  it("renders a page once, then serves the same page from the cache, with its own Cache-Control and no internal headers", async () => {
    const first = await fetchCachedPage("/routes/south-downs-way");
    const second = await fetchCachedPage("/routes/south-downs-way");

    expect(first.cache).toBe("miss");
    expect(second.cache).toBe("hit");
    expect(second.body).toBe(first.body);
    expect(second.response.headers.get("Cache-Control")).toBe(first.response.headers.get("Cache-Control"));
    expect(first.response.headers.get("X-Page-Cache-Control")).toBeNull();
    expect(second.response.headers.get("X-Page-Cache-Control")).toBeNull();
  });

  it("keeps allowlisted query parameters apart while ignoring tracking parameters and parameter order", async () => {
    await fetchCachedPage("/?q=south&network=national");

    expect((await fetchCachedPage("/?q=great")).cache).toBe("miss");
    expect((await fetchCachedPage("/?network=national&q=south&utm_source=newsletter")).cache).toBe("hit");

    await fetchCachedPage("/routes/west-highland-way");
    expect((await fetchCachedPage("/routes/west-highland-way?utm_medium=share&fbclid=abc")).cache).toBe("hit");
    expect((await fetchCachedPage("/routes/west-highland-way?basemap=protomaps")).cache).toBe("miss");
  });

  it("renders afresh once a new routes or places import has run", async () => {
    await fetchCachedPage("/data");
    expect((await fetchCachedPage("/data")).cache).toBe("hit");

    await recordImportRun(env.CORE_DB, {
      dataset: "routes",
      source: "test",
      startedAt: "2027-01-04T05:00:00Z",
      finishedAt: "2027-01-04T05:10:00Z",
      rowCount: 1,
    });
    await expireDataVersionCache();

    expect((await fetchCachedPage("/data")).cache).toBe("miss");
    expect((await fetchCachedPage("/data")).cache).toBe("hit");

    await recordImportRun(env.PLACES_GB_DB, {
      dataset: "places",
      source: "test",
      startedAt: "2027-01-05T05:00:00Z",
      finishedAt: "2027-01-05T05:10:00Z",
      rowCount: 1,
    });
    await expireDataVersionCache();

    expect((await fetchCachedPage("/data")).cache).toBe("miss");
  });

  it("renders afresh once the browsing overview has been replaced", async () => {
    const originalPointer = await (await env.ASSETS_BUCKET.get("overview/current.json"))!.text();
    try {
      await fetchCachedPage("/?q=pennine");
      expect((await fetchCachedPage("/?q=pennine")).cache).toBe("hit");

      const parsed = JSON.parse(originalPointer) as Record<string, unknown>;
      await env.ASSETS_BUCKET.put("overview/current.json", JSON.stringify({ ...parsed, replacedBy: "a test" }));
      await expireDataVersionCache();

      expect((await fetchCachedPage("/?q=pennine")).cache).toBe("miss");
    } finally {
      await env.ASSETS_BUCKET.put("overview/current.json", originalPointer);
      await expireDataVersionCache();
    }
  });

  it("renders afresh once the published basemap build changes", async () => {
    const originalBasemap = await env.ASSETS_BUCKET.get(CURRENT_BASEMAP_BUILD_KEY);
    const originalBasemapText = originalBasemap ? await originalBasemap.text() : null;
    try {
      await fetchCachedPage("/data?basemap=protomaps");
      expect((await fetchCachedPage("/data?basemap=protomaps")).cache).toBe("hit");

      await env.ASSETS_BUCKET.put(
        CURRENT_BASEMAP_BUILD_KEY,
        JSON.stringify({
          build: "20270106",
          archiveKey: "basemap/uk-20270106.pmtiles",
          archiveBytes: 1,
          assetsCommit: "abc",
        }),
      );
      await expireDataVersionCache();

      expect((await fetchCachedPage("/data?basemap=protomaps")).cache).toBe("miss");
    } finally {
      if (originalBasemapText === null) await env.ASSETS_BUCKET.delete(CURRENT_BASEMAP_BUILD_KEY);
      else await env.ASSETS_BUCKET.put(CURRENT_BASEMAP_BUILD_KEY, originalBasemapText);
      await expireDataVersionCache();
    }
  });

  it("renders a route book afresh once any book has been edited, and drops a deleted book's page", async () => {
    const bookId = await insertBook({ slug: "cached-book", title: "Before the edit" });
    await expireDataVersionCache();
    await fetchCachedPage("/books/cached-book");
    expect((await fetchCachedPage("/books/cached-book")).cache).toBe("hit");

    await env.CORE_DB.prepare("UPDATE route_books SET title = 'After the edit', updated_at = ? WHERE id = ?")
      .bind("2026-12-30T18:00:00.000Z", bookId)
      .run();
    await expireDataVersionCache();
    const edited = await fetchCachedPage("/books/cached-book");

    expect(edited.cache).toBe("miss");
    expect(edited.body).toContain("After the edit");

    await env.CORE_DB.prepare("DELETE FROM route_books WHERE id = ?").bind(bookId).run();
    await expireDataVersionCache();

    expect((await fetchCachedPage("/books/cached-book")).response.status).toBe(404);
  });

  it("shows a book published in the admin on /books straight away, in the admin's own data centre", async () => {
    const bookId = await insertBook({ slug: "just-published", title: "Just published", status: "draft" });
    await expireDataVersionCache();
    await fetchCachedPage("/books");
    expect((await fetchCachedPage("/books")).cache).toBe("hit");

    await submitAdminForm(`/admin/books/${bookId}`, {
      intent: "save",
      title: "Just published",
      slug: "just-published",
      status: "published",
    });
    const books = await fetchCachedPage("/books");

    expect(books.cache).toBe("miss");
    expect(books.body).toContain("Just published");
  });

  it("never sends a visitor's sign-in back to the address of whoever filled the cache", async () => {
    const firstVisit = await fetchCachedPage("/routes/pennine-way?utm_source=someone-else");
    const nextVisit = await fetchCachedPage("/routes/pennine-way");

    expect(firstVisit.cache).toBe("miss");
    expect(nextVisit.cache).toBe("hit");
    expect(await attributesOf(nextVisit.body, "header a[href^='/auth/sign-in']", "href")).toEqual([
      "/auth/sign-in?return_to=%2Froutes%2Fpennine-way",
    ]);
  });

  it("never caches the API (regardless of case), client .data requests, /tiles/*, no-store pages, or 404s", async () => {
    expect((await fetchCachedPage("/api/routes")).cache).toBeNull();
    expect((await fetchCachedPage("/API/routes")).cache).toBeNull();
    expect((await fetchCachedPage("/books.data")).cache).toBeNull();
    expect((await fetchCachedPage("/tiles/basemap.json")).cache).toBeNull();

    // A 200 HTML page with Cache-Control: no-store (such as the home page when the overview is absent) is never cached.
    const originalPointer = await (await env.ASSETS_BUCKET.get("overview/current.json"))!.text();
    try {
      await env.ASSETS_BUCKET.delete("overview/current.json");
      await expireDataVersionCache();
      const firstNoStore = await fetchCachedPage("/");
      const secondNoStore = await fetchCachedPage("/");
      expect(firstNoStore.response.status).toBe(200);
      expect(firstNoStore.response.headers.get("Cache-Control")).toBe("no-store");
      expect(firstNoStore.cache).toBeNull();
      expect(secondNoStore.cache).toBeNull();
    } finally {
      await env.ASSETS_BUCKET.put("overview/current.json", originalPointer);
      await expireDataVersionCache();
    }

    await fetchCachedPage("/routes/no-such-route");
    const notFound = await fetchCachedPage("/routes/no-such-route");
    expect(notFound.response.status).toBe(404);
    expect(notFound.cache).toBeNull();
  });
});

describe("pages for signed-in people", () => {
  const ANONYMOUS = new CookieJar();

  it("never serves a signed-in person a signed-out page kept in the cache", async () => {
    await fetchCachedPage("/books?for=everyone");
    expect((await fetchCachedPage("/books?for=everyone")).cache).toBe("hit");
    const { jar } = await signIn();

    const signedInPage = await fetchAs(jar, "/books?for=everyone");

    expect(signedInPage.headers.get("X-Page-Cache")).toBeNull();
    expect(await textOf(await signedInPage.text(), "header")).toContain("Test Person");
  });

  it("never keeps a signed-in person's page for anyone else, nor lets browsers keep it", async () => {
    await insertBook({ slug: "signed-in-uncached-book", title: "Signed-in uncached book" });
    await expireDataVersionCache();
    const { jar } = await signIn();
    const signedInPage = await fetchAs(jar, "/books/signed-in-uncached-book");
    await signedInPage.text();

    const anonymousPage = await fetchAs(ANONYMOUS, "/books/signed-in-uncached-book");

    expect(signedInPage.headers.get("Cache-Control")).toBe("private, no-store");
    expect(anonymousPage.headers.get("X-Page-Cache")).toBe("miss");
    const header = await textOf(await anonymousPage.text(), "header");
    expect(header).toContain("Sign in");
    expect(header).not.toContain("Test Person");
  });

  it("tells browsers a page differs once someone signs in, so they don't show the signed-out copy they kept", async () => {
    const page = await fetchAs(ANONYMOUS, "/books");

    expect(page.headers.get("Vary")).toContain("Cookie");
  });
});
