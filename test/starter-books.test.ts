import { env, exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

import starterBooksSql from "../scripts/route-books/starter-books.sql?raw";

/** Runs the seed as Wrangler does: its statements one after another. */
async function applyStarterBooks() {
  const statements = starterBooksSql
    .replace(/^--.*$/gm, "")
    .split(/;\s*$/m)
    .map((statement) => statement.trim())
    .filter((statement) => statement.length > 0);
  await env.CORE_DB.batch(statements.map((statement) => env.CORE_DB.prepare(statement)));
}

async function startingBooks() {
  const { results } = await env.CORE_DB.prepare(
    `SELECT route_books.slug, route_books.status, count(route_book_routes.route_id) AS routes
     FROM route_books LEFT JOIN route_book_routes ON route_book_routes.book_id = route_books.id
     GROUP BY route_books.id ORDER BY route_books.position`,
  ).all<{ slug: string; status: string; routes: number }>();
  return results;
}

describe("the starter route books", () => {
  it("are added as drafts, so none of them is public yet", async () => {
    await applyStarterBooks();

    expect(await startingBooks()).toEqual([
      { slug: "englands-national-trails", status: "draft", routes: 15 },
      { slug: "caminos-to-santiago", status: "draft", routes: 6 },
      { slug: "londons-capital-ring-and-loop", status: "draft", routes: 2 },
    ]);
    const booksPage = await (await exports.default.fetch("https://hiking.test/books")).text();
    expect(booksPage).toContain("There are no route books yet.");
    expect((await exports.default.fetch("https://hiking.test/books/englands-national-trails")).status).toBe(404);
  });

  it("leave books that are already there alone if applied again", async () => {
    await applyStarterBooks();
    await env.CORE_DB.prepare(
      "UPDATE route_books SET title = 'Edited', status = 'published' WHERE slug = 'caminos-to-santiago'",
    ).run();
    await env.CORE_DB.prepare("DELETE FROM route_book_routes WHERE route_id = 'osm:relation:385098'").run();

    await applyStarterBooks();

    const caminos = await env.CORE_DB.prepare(
      "SELECT title, status FROM route_books WHERE slug = 'caminos-to-santiago'",
    ).first();
    expect(caminos).toEqual({ title: "Edited", status: "published" });
    expect((await startingBooks()).map((book) => book.routes)).toEqual([15, 5, 2]);
  });
});
