import { env, exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

import { signedInHeaders } from "./support/access-tokens";
import { adminPage, submitAdminForm } from "./support/admin";
import { textOf, textsOf } from "./support/html";
import { insertBook } from "./support/route-books";
import { seedRoute } from "./support/routes";

const idOf = (slug: string) => seedRoute(slug).id;

async function publicPage(path: string) {
  const response = await exports.default.fetch(`https://hiking.test${path}`, { redirect: "manual" });
  return { response, html: await response.text() };
}

function bookWithSlug(slug: string) {
  return env.CORE_DB.prepare("SELECT * FROM route_books WHERE slug = ?").bind(slug).first<Record<string, unknown>>();
}

const bookFields = (fields: Record<string, string>) => ({
  intent: "save",
  title: "A book",
  slug: "a-book",
  area: "",
  intro: "",
  status: "draft",
  ...fields,
});

describe("the admin's list of route books", () => {
  it("shows every book in order, drafts too, with how many routes can't be shown", async () => {
    await insertBook({
      slug: "listed-second",
      title: "Listed second",
      position: 5,
      routes: [{ id: "osm:relation:1" }],
    });
    await insertBook({ slug: "listed-first", title: "Listed first", status: "draft", position: 4 });

    const { response, html } = await adminPage("/admin/books");

    expect(response.status).toBe(200);
    const rows = await textsOf(html, '[aria-label="Route books"] > li');
    expect(rows.slice(-2)).toEqual([
      expect.stringMatching(/^Listed first Draft 0 routes/),
      expect.stringMatching(/^Listed second Published 1 route 1 route can't be shown publicly/),
    ]);
  });

  it("creates a draft from a title, making its slug, and opens it for editing", async () => {
    const { response, location } = await submitAdminForm("/admin/books", {
      intent: "create",
      title: "Scotland's Great Trails",
      slug: "",
      area: "Scotland",
    });

    const book = await bookWithSlug("scotlands-great-trails");
    expect(response.status).toBe(302);
    expect(location).toBe(`/admin/books/${book?.id}`);
    expect(book).toMatchObject({ title: "Scotland's Great Trails", area: "Scotland", status: "draft" });
    expect(await textOf((await publicPage("/books")).html, "main")).not.toContain("Scotland's Great Trails");
  });

  it("refuses a slug in the wrong form, or one another book has, keeping what was typed", async () => {
    await insertBook({ slug: "taken", title: "Taken" });

    const badForm = await submitAdminForm("/admin/books", { intent: "create", title: "Bad", slug: "Not A Slug!" });
    const taken = await submitAdminForm("/admin/books", { intent: "create", title: "Clash", slug: "taken" });

    expect(badForm.response.status).toBe(400);
    expect(await textOf(badForm.html, "#slug-error")).toMatch(/lower-case letters, digits and single hyphens/);
    expect(taken.response.status).toBe(400);
    expect(await textOf(taken.html, "#slug-error")).toBe("Another book already has the slug taken.");
    expect(taken.html).toContain('value="Clash"');
  });

  it("moves a book up the order /books lists them in", async () => {
    await insertBook({ slug: "order-a", title: "Order A", position: 100 });
    const second = await insertBook({ slug: "order-b", title: "Order B", position: 101 });

    await submitAdminForm("/admin/books", { intent: "move", bookId: String(second), direction: "up" });

    const titles = await textsOf((await publicPage("/books")).html, '[aria-label="Route books"] li span:first-child');
    expect(titles.indexOf("Order B")).toBeLessThan(titles.indexOf("Order A"));
  });

  it("rejects unknown intents and invalid move parameters on /admin/books with 400", async () => {
    const unknown = await submitAdminForm("/admin/books", { intent: "purge" });
    const badId = await submitAdminForm("/admin/books", { intent: "move", bookId: "not-a-number", direction: "up" });
    const badDirection = await submitAdminForm("/admin/books", { intent: "move", bookId: "1", direction: "sideways" });

    expect(unknown.response.status).toBe(400);
    expect(badId.response.status).toBe(400);
    expect(badDirection.response.status).toBe(400);
  });
});

describe("editing a route book", () => {
  it("saves the book's details, and publishing it puts it on /books", async () => {
    const bookId = await insertBook({ slug: "to-publish", title: "To publish", status: "draft" });

    const { response, location } = await submitAdminForm(
      `/admin/books/${bookId}`,
      bookFields({
        title: "Published now",
        slug: "to-publish",
        area: "Wales",
        intro: "First.\n\nSecond.",
        status: "published",
      }),
    );

    expect(response.status).toBe(302);
    expect(location).toBe(`/admin/books/${bookId}`);
    expect(await bookWithSlug("to-publish")).toMatchObject({
      title: "Published now",
      area: "Wales",
      intro: "First.\n\nSecond.",
      status: "published",
      published_at: expect.any(String),
    });
    expect(await textOf((await publicPage("/books")).html, "main")).toContain("Published now");
    expect((await publicPage("/books/to-publish")).response.status).toBe(200);
  });

  it("keeps the old address working when the slug changes", async () => {
    const bookId = await insertBook({ slug: "before-rename", title: "Renamed" });

    await submitAdminForm(
      `/admin/books/${bookId}`,
      bookFields({ title: "Renamed", slug: "after-rename", status: "published" }),
    );

    const old = await publicPage("/books/before-rename");
    expect(old.response.status).toBe(301);
    expect(old.response.headers.get("location")).toBe("https://hiking.test/books/after-rename");
  });

  it("refuses details that are too long or missing, saving nothing", async () => {
    const bookId = await insertBook({ slug: "unchanged", title: "Unchanged" });

    const { response, html } = await submitAdminForm(
      `/admin/books/${bookId}`,
      bookFields({ title: "", slug: "unchanged", intro: "x".repeat(5001) }),
    );

    expect(response.status).toBe(400);
    expect(await textOf(html, "#title-error")).toBe("Give the book a title.");
    expect(await textOf(html, "#intro-error")).toBe("The intro can be at most 5000 characters.");
    expect(await bookWithSlug("unchanged")).toMatchObject({ title: "Unchanged" });
  });

  it("flags the routes that the public page can't show", async () => {
    const bookId = await insertBook({
      slug: "flagged",
      title: "Flagged",
      routes: [
        { id: idOf("south-downs-way") },
        { id: "osm:relation:1" },
        { id: idOf("west-highland-way-milngavie-to-drymen") },
      ],
    });

    const { html } = await adminPage(`/admin/books/${bookId}`);

    const entries = await textsOf(html, '[aria-label="Routes in this book"] > li');
    expect(entries).toHaveLength(3);
    expect(entries[0]).not.toMatch(/not shown on the public page/);
    expect(entries[1]).toMatch(/^osm:relation:1 No longer in the routes data: not shown on the public page\./);
    expect(entries[2]).toMatch(/Now a stage or variant, not a main route: not shown on the public page\./);
  });

  it("deletes a book only once the deletion is confirmed", async () => {
    const bookId = await insertBook({ slug: "doomed", title: "Doomed", routes: [{ id: idOf("pennine-way") }] });

    const unconfirmed = await submitAdminForm(`/admin/books/${bookId}`, { intent: "delete" });
    expect(unconfirmed.response.status).toBe(400);
    expect(await bookWithSlug("doomed")).not.toBeNull();

    const confirmed = await submitAdminForm(`/admin/books/${bookId}`, { intent: "delete", confirm: "yes" });
    expect(confirmed.location).toBe("/admin/books");
    expect(await bookWithSlug("doomed")).toBeNull();
    const leftOver = await env.CORE_DB.prepare("SELECT count(*) AS rows FROM route_book_routes WHERE book_id = ?")
      .bind(bookId)
      .first<{ rows: number }>();
    expect(leftOver?.rows).toBe(0);
    expect((await publicPage("/books/doomed")).response.status).toBe(404);
  });

  it("is not found for a book that doesn't exist, including confirmed deletes", async () => {
    expect((await adminPage("/admin/books/999999")).response.status).toBe(404);
    expect((await adminPage("/admin/books/not-a-number")).response.status).toBe(404);
    expect((await submitAdminForm("/admin/books/999999", { intent: "delete", confirm: "yes" })).response.status).toBe(
      404,
    );
  });
});

describe("the admin's book pages", () => {
  it("are refused without Cloudflare Access's sign-in", async () => {
    const bookId = await insertBook({ slug: "private-draft", title: "Private draft", status: "draft" });

    const paths = ["/admin/books", `/admin/books/${bookId}`];
    const responses = await Promise.all(
      paths.map(async (path) => {
        const response = await exports.default.fetch(`https://hiking.test${path}`);
        return { status: response.status, body: await response.text() };
      }),
    );

    for (const { status, body } of responses) {
      expect(status).toBe(403);
      expect(body).not.toContain("Private draft");
    }
  });

  it("refuse a form posted from another site", async () => {
    const bookId = await insertBook({ slug: "cross-site", title: "Cross site" });
    const response = await exports.default.fetch(`https://hiking.test/admin/books/${bookId}`, {
      method: "POST",
      headers: { ...(await signedInHeaders()), Origin: "https://evil.test" },
      body: new URLSearchParams({ intent: "delete", confirm: "yes" }),
    });

    expect(response.status).toBe(403);
    expect(await bookWithSlug("cross-site")).not.toBeNull();
  });
});
