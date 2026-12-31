import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";

import starterBooksSql from "../scripts/route-books/starter-books.sql?raw";
import { adminPage, submitAdminForm } from "./support/admin";
import { attributesOf, textOf, textsOf } from "./support/html";
import { fetchPage } from "./support/site";

/** Runs the seed as Wrangler does: its statements one after another. */
async function applyStarterBooks() {
  const statements = starterBooksSql
    .replace(/^--.*$/gm, "")
    .split(/;\s*$/m)
    .map((statement) => statement.trim())
    .filter((statement) => statement.length > 0);
  await env.CORE_DB.batch(statements.map((statement) => env.CORE_DB.prepare(statement)));
}

beforeEach(async () => {
  await env.CORE_DB.batch([
    env.CORE_DB.prepare("DELETE FROM route_books"),
    env.CORE_DB.prepare("DELETE FROM route_book_slug_aliases"),
  ]);
});

describe("the starter route books", () => {
  it("are added as drafts, so none of them is public yet", async () => {
    await applyStarterBooks();

    const admin = await adminPage("/admin/books");
    expect(admin.response.status).toBe(200);
    expect(await textsOf(admin.html, '[aria-label="Route books"] > li')).toEqual([
      expect.stringMatching(/^England's National Trails Draft England · 15 routes/),
      expect.stringMatching(/^The Caminos to Santiago Draft Spain and Portugal · 6 routes/),
      expect.stringMatching(/^London's Capital Ring and LOOP Draft London · 2 routes/),
    ]);

    const booksPage = await fetchPage("/books");
    expect(await textOf(booksPage.html, "main")).toContain("There are no route books yet.");
    expect((await fetchPage("/books/englands-national-trails")).response.status).toBe(404);
  });

  it("leave books that are already there alone if applied again", async () => {
    await applyStarterBooks();

    const initialAdmin = await adminPage("/admin/books");
    const bookLinks = await attributesOf(initialAdmin.html, '[aria-label="Route books"] > li a', "href");
    const caminosPath = bookLinks[1]!;

    await submitAdminForm(caminosPath, {
      intent: "save",
      title: "Edited",
      slug: "caminos-to-santiago",
      area: "Spain and Portugal",
      intro: "",
      status: "published",
    });
    await submitAdminForm(caminosPath, { intent: "remove-route", routeId: "osm:relation:385098" });

    await applyStarterBooks();

    const afterReapply = await adminPage("/admin/books");
    expect(await textsOf(afterReapply.html, '[aria-label="Route books"] > li')).toEqual([
      expect.stringMatching(/^England's National Trails Draft England · 15 routes/),
      expect.stringMatching(/^Edited Published Spain and Portugal · 5 routes/),
      expect.stringMatching(/^London's Capital Ring and LOOP Draft London · 2 routes/),
    ]);

    const publicCaminos = await fetchPage("/books/caminos-to-santiago");
    expect(publicCaminos.response.status).toBe(200);
    expect(await textOf(publicCaminos.html, "article h2")).toBe("Edited");
  });
});
