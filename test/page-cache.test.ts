import { env, exports } from "cloudflare:workers";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { DATA_VERSION_CACHE_KEY } from "~/lib/data-version.server";
import { forgetCached } from "~/lib/edge-cache.server";

import { CookieJar, fetchAs, signIn } from "./support/accounts";
import { submitAdminForm } from "./support/admin";
import { attributesOf, textOf } from "./support/html";
import { insertBook } from "./support/route-books";

beforeAll(() => {
  // The Worker tests run with the page cache off (vitest.config.ts); these are the cache's own.
  Object.assign(env, { PAGE_CACHE: "on" });
});

afterAll(() => {
  Object.assign(env, { PAGE_CACHE: "off" });
});

async function fetchPage(path: string) {
  const response = await exports.default.fetch(`https://hiking.test${path}`);
  return { response, body: await response.text(), cache: response.headers.get("X-Page-Cache") };
}

/** What a data centre sees once its minute-long hold on the data version runs out. */
async function afterTheDataVersionIsReadAgain() {
  await forgetCached(DATA_VERSION_CACHE_KEY);
}

describe("pages served from the edge cache", () => {
  it("renders a page once, then serves the same page from the cache, with its own Cache-Control", async () => {
    const first = await fetchPage("/routes/south-downs-way");
    const second = await fetchPage("/routes/south-downs-way");

    expect(first.cache).toBe("miss");
    expect(second.cache).toBe("hit");
    expect(second.body).toBe(first.body);
    expect(second.response.headers.get("Cache-Control")).toBe(first.response.headers.get("Cache-Control"));
  });

  it("keeps allowlisted query parameters apart while ignoring tracking parameters and parameter order", async () => {
    await fetchPage("/?q=south&network=national");

    expect((await fetchPage("/?q=great")).cache).toBe("miss");
    expect((await fetchPage("/?network=national&q=south&utm_source=newsletter")).cache).toBe("hit");

    await fetchPage("/routes/west-highland-way");
    expect((await fetchPage("/routes/west-highland-way?utm_medium=share&fbclid=abc")).cache).toBe("hit");
    expect((await fetchPage("/routes/west-highland-way?basemap=protomaps")).cache).toBe("miss");
  });

  it("renders afresh once a new import has run", async () => {
    await fetchPage("/data");
    expect((await fetchPage("/data")).cache).toBe("hit");

    await env.CORE_DB.prepare(
      `INSERT INTO import_runs (dataset, source, source_timestamp, started_at, finished_at, row_count, status)
       VALUES ('routes', 'test', NULL, '2027-01-04T05:00:00Z', '2027-01-04T05:10:00Z', 1, 'succeeded')`,
    ).run();
    await afterTheDataVersionIsReadAgain();

    expect((await fetchPage("/data")).cache).toBe("miss");
  });

  it("renders afresh once the browsing overview has been replaced", async () => {
    await fetchPage("/?q=pennine");
    expect((await fetchPage("/?q=pennine")).cache).toBe("hit");

    const pointer = await (await env.ASSETS_BUCKET.get("overview/current.json"))!.text();
    await env.ASSETS_BUCKET.put("overview/current.json", pointer.replace("}", ',"replacedBy":"a test"}'));
    await afterTheDataVersionIsReadAgain();

    expect((await fetchPage("/?q=pennine")).cache).toBe("miss");
  });

  it("renders a route book afresh once any book has been edited, and drops a deleted book's page", async () => {
    const bookId = await insertBook({ slug: "cached-book", title: "Before the edit" });
    await fetchPage("/books/cached-book");
    expect((await fetchPage("/books/cached-book")).cache).toBe("hit");

    await env.CORE_DB.prepare("UPDATE route_books SET title = 'After the edit', updated_at = ? WHERE id = ?")
      .bind("2026-12-30T18:00:00.000Z", bookId)
      .run();
    await afterTheDataVersionIsReadAgain();
    const edited = await fetchPage("/books/cached-book");

    expect(edited.cache).toBe("miss");
    expect(edited.body).toContain("After the edit");

    await env.CORE_DB.prepare("DELETE FROM route_books WHERE id = ?").bind(bookId).run();
    await afterTheDataVersionIsReadAgain();

    expect((await fetchPage("/books/cached-book")).response.status).toBe(404);
  });

  it("shows a book published in the admin on /books straight away, in the admin's own data centre", async () => {
    const bookId = await insertBook({ slug: "just-published", title: "Just published", status: "draft" });
    await afterTheDataVersionIsReadAgain();
    await fetchPage("/books");
    expect((await fetchPage("/books")).cache).toBe("hit");

    await submitAdminForm(`/admin/books/${bookId}`, {
      intent: "save",
      title: "Just published",
      slug: "just-published",
      status: "published",
    });
    const books = await fetchPage("/books");

    expect(books.cache).toBe("miss");
    expect(books.body).toContain("Just published");
  });

  it("never sends a visitor's sign-in back to the address of whoever filled the cache", async () => {
    const firstVisit = await fetchPage("/routes/pennine-way?utm_source=someone-else");
    const nextVisit = await fetchPage("/routes/pennine-way");

    expect(firstVisit.cache).toBe("miss");
    expect(nextVisit.cache).toBe("hit");
    expect(await attributesOf(nextVisit.body, "header a[href^='/auth/sign-in']", "href")).toEqual([
      "/auth/sign-in?return_to=%2Froutes%2Fpennine-way",
    ]);
  });

  it("never caches the API (regardless of case), or a page that isn't found", async () => {
    expect((await fetchPage("/api/routes")).cache).toBeNull();
    expect((await fetchPage("/API/routes")).cache).toBeNull();
    await fetchPage("/routes/no-such-route");

    const notFound = await fetchPage("/routes/no-such-route");
    expect(notFound.response.status).toBe(404);
    expect(notFound.cache).toBeNull();
  });
});

describe("pages for signed-in people", () => {
  const ANONYMOUS = new CookieJar();

  it("never serves a signed-in person a signed-out page kept in the cache", async () => {
    await fetchPage("/books?for=everyone");
    expect((await fetchPage("/books?for=everyone")).cache).toBe("hit");
    const { jar } = await signIn();

    const signedInPage = await fetchAs(jar, "/books?for=everyone");

    expect(signedInPage.headers.get("X-Page-Cache")).toBeNull();
    expect(await textOf(await signedInPage.text(), "header")).toContain("Test Person");
  });

  it("never keeps a signed-in person's page for anyone else, nor lets browsers keep it", async () => {
    await insertBook({ slug: "signed-in-uncached-book", title: "Signed-in uncached book" });
    await afterTheDataVersionIsReadAgain();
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
