import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";

import { signedInHeaders } from "./support/access-tokens";
import { adminPage, submitAdminForm } from "./support/admin";
import { attributeOf, attributesOf, textOf, textsOf } from "./support/html";
import { insertBook } from "./support/route-books";
import { seedRouteId } from "./support/routes";
import { fetchFromSite, fetchWithoutFollowing, SITE } from "./support/site";

async function publicPage(path: string) {
  const response = await fetchWithoutFollowing(path);
  return { response, html: await response.text() };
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

beforeEach(async () => {
  await env.CORE_DB.batch([
    env.CORE_DB.prepare("DELETE FROM route_books"),
    env.CORE_DB.prepare("DELETE FROM route_book_slug_aliases"),
  ]);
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
    expect(rows).toEqual([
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

    expect(response.status).toBe(302);
    expect(location).toMatch(/^\/admin\/books\/\d+$/);

    const editor = await adminPage(location!);
    expect(editor.response.status).toBe(200);
    expect(await textOf(editor.html, "h2")).toBe("Scotland's Great Trails");
    expect(await attributeOf(editor.html, 'input[name="slug"]', "value")).toBe("scotlands-great-trails");
    expect(await attributeOf(editor.html, 'input[name="area"]', "value")).toBe("Scotland");
    expect(await attributeOf(editor.html, 'input[name="status"][checked]', "value")).toBe("draft");
    expect(await textOf((await publicPage("/books")).html, "main")).not.toContain("Scotland's Great Trails");
  });

  it("refuses a slug in the wrong form, or one another book has, keeping what was typed", async () => {
    await insertBook({ slug: "taken", title: "Taken" });

    const badForm = await submitAdminForm("/admin/books", { intent: "create", title: "Bad", slug: "Not A Slug!" });
    const taken = await submitAdminForm("/admin/books", { intent: "create", title: "Clash", slug: "taken" });

    expect(badForm.response.status).toBe(400);
    expect(await attributeOf(badForm.html, 'input[name="slug"]', "aria-invalid")).toBe("true");
    expect(await textOf(badForm.html, "form")).toMatch(/lower-case letters, digits and single hyphens/);

    expect(taken.response.status).toBe(400);
    expect(await attributeOf(taken.html, 'input[name="slug"]', "aria-invalid")).toBe("true");
    expect(await textOf(taken.html, "form")).toContain("Another book already has the slug taken.");
    expect(await attributeOf(taken.html, 'input[name="title"]', "value")).toBe("Clash");
  });

  it("moves a book up the order /books lists them in", async () => {
    await insertBook({ slug: "order-a", title: "Order A", position: 100 });
    const second = await insertBook({ slug: "order-b", title: "Order B", position: 101 });

    await submitAdminForm("/admin/books", { intent: "move", bookId: String(second), direction: "up" });

    const hrefs = await attributesOf((await publicPage("/books")).html, '[aria-label="Route books"] a', "href");
    expect(hrefs).toEqual(["/books/order-b", "/books/order-a"]);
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

    expect(await textOf((await publicPage("/books")).html, "main")).toContain("Published now");
    const published = await publicPage("/books/to-publish");
    expect(published.response.status).toBe(200);
    expect(await textOf(published.html, "article h2")).toBe("Published now");
    expect(await textOf(published.html, "article header p")).toContain("Wales");
    expect(await textsOf(published.html, '[aria-label="About this book"] p')).toEqual(["First.", "Second."]);
  });

  it("keeps the old address working when the slug changes", async () => {
    const bookId = await insertBook({ slug: "before-rename", title: "Renamed" });

    await submitAdminForm(
      `/admin/books/${bookId}`,
      bookFields({ title: "Renamed", slug: "after-rename", status: "published" }),
    );

    const old = await publicPage("/books/before-rename");
    expect(old.response.status).toBe(301);
    expect(old.response.headers.get("location")).toBe(`${SITE}/books/after-rename`);
  });

  it("renaming a book A -> B -> A renders 200 on A with no redirect loop and redirects B -> A", async () => {
    const bookId = await insertBook({ slug: "slug-a", title: "Back and Forth" });

    await submitAdminForm(
      `/admin/books/${bookId}`,
      bookFields({ title: "Back and Forth", slug: "slug-b", status: "published" }),
    );
    await submitAdminForm(
      `/admin/books/${bookId}`,
      bookFields({ title: "Back and Forth", slug: "slug-a", status: "published" }),
    );

    const atA = await publicPage("/books/slug-a");
    expect(atA.response.status).toBe(200);
    expect(await textOf(atA.html, "article h2")).toBe("Back and Forth");

    const atB = await publicPage("/books/slug-b");
    expect(atB.response.status).toBe(301);
    expect(atB.response.headers.get("location")).toBe(`${SITE}/books/slug-a`);
  });

  it("allows creating and publishing a new book using a former alias slug", async () => {
    const firstId = await insertBook({ slug: "recycled-slug", title: "First Book" });
    await submitAdminForm(
      `/admin/books/${firstId}`,
      bookFields({ title: "First Book", slug: "first-book-moved", status: "published" }),
    );

    const created = await submitAdminForm("/admin/books", {
      intent: "create",
      title: "Second Book",
      slug: "recycled-slug",
      area: "England",
    });
    expect(created.response.status).toBe(302);
    await submitAdminForm(
      created.location!,
      bookFields({ title: "Second Book", slug: "recycled-slug", area: "England", status: "published" }),
    );

    const reused = await publicPage("/books/recycled-slug");
    expect(reused.response.status).toBe(200);
    expect(await textOf(reused.html, "article h2")).toBe("Second Book");
  });

  it("returns 404 for an old slug after a renamed book is turned back into a draft", async () => {
    const bookId = await insertBook({ slug: "once-public", title: "Once Public" });
    await submitAdminForm(
      `/admin/books/${bookId}`,
      bookFields({ title: "Once Public", slug: "renamed-public", status: "published" }),
    );
    expect((await publicPage("/books/once-public")).response.status).toBe(301);

    await submitAdminForm(
      `/admin/books/${bookId}`,
      bookFields({ title: "Once Public", slug: "renamed-public", status: "draft" }),
    );

    expect((await publicPage("/books/once-public")).response.status).toBe(404);
    expect((await publicPage("/books/renamed-public")).response.status).toBe(404);
  });

  it("refuses details that are too long or missing, saving nothing", async () => {
    const bookId = await insertBook({ slug: "unchanged", title: "Unchanged" });

    const { response, html } = await submitAdminForm(
      `/admin/books/${bookId}`,
      bookFields({ title: "", slug: "unchanged", intro: "x".repeat(5001) }),
    );

    expect(response.status).toBe(400);
    expect(await attributeOf(html, 'input[name="title"]', "aria-invalid")).toBe("true");
    expect(await attributeOf(html, 'textarea[name="intro"]', "aria-invalid")).toBe("true");
    const formText = await textOf(html, 'form[aria-label="Book details"]');
    expect(formText).toContain("Give the book a title.");
    expect(formText).toContain("The intro can be at most 5000 characters.");
    expect(await textOf((await adminPage(`/admin/books/${bookId}`)).html, "h2")).toBe("Unchanged");
  });

  it("flags the routes that the public page can't show", async () => {
    const bookId = await insertBook({
      slug: "flagged",
      title: "Flagged",
      routes: [
        { id: seedRouteId("south-downs-way") },
        { id: "osm:relation:1" },
        { id: seedRouteId("west-highland-way-milngavie-to-drymen") },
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
    const bookId = await insertBook({ slug: "doomed", title: "Doomed", routes: [{ id: seedRouteId("pennine-way") }] });

    const unconfirmed = await submitAdminForm(`/admin/books/${bookId}`, { intent: "delete" });
    expect(unconfirmed.response.status).toBe(400);
    expect(await textOf(unconfirmed.html, '[role="alert"]')).toContain("Tick the box to confirm");
    expect((await adminPage(`/admin/books/${bookId}`)).response.status).toBe(200);

    const confirmed = await submitAdminForm(`/admin/books/${bookId}`, { intent: "delete", confirm: "yes" });
    expect(confirmed.location).toBe("/admin/books");
    expect((await adminPage(`/admin/books/${bookId}`)).response.status).toBe(404);
    expect((await publicPage("/books/doomed")).response.status).toBe(404);
    // FK cascade deletion invariant (not directly observable via HTTP):
    const leftOver = await env.CORE_DB.prepare("SELECT count(*) AS rows FROM route_book_routes WHERE book_id = ?")
      .bind(bookId)
      .first<{ rows: number }>();
    expect(leftOver?.rows).toBe(0);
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
        const response = await fetchFromSite(path);
        return { status: response.status, body: await response.text() };
      }),
    );

    for (const { status, body } of responses) {
      expect(status).toBe(403);
      expect(body).not.toContain("Private draft");
    }
  });

  it("refuse a form posted from another site or with Origin: null", async () => {
    const bookId = await insertBook({ slug: "cross-site", title: "Cross site" });
    const headers = await signedInHeaders();

    const crossSite = await fetchFromSite(`/admin/books/${bookId}`, {
      method: "POST",
      headers: { ...headers, Origin: "https://evil.test" },
      body: new URLSearchParams({ intent: "delete", confirm: "yes" }),
    });
    const nullOrigin = await fetchFromSite("/admin/books", {
      method: "POST",
      headers: { ...headers, Origin: "null" },
      body: new URLSearchParams({ intent: "create", title: "Sandboxed" }),
    });

    expect(crossSite.status).toBe(403);
    expect(nullOrigin.status).toBe(403);
    expect((await adminPage(`/admin/books/${bookId}`)).response.status).toBe(200);
  });
});
