import { env, exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

import { adminPage, submitAdminForm } from "./support/admin";
import { attributesOf, textOf, textsOf } from "./support/html";
import { insertBook } from "./support/route-books";
import { seedRoute } from "./support/routes";

const idOf = (slug: string) => seedRoute(slug).id;

async function publicRouteLinks(bookSlug: string) {
  const response = await exports.default.fetch(`https://hiking.test/books/${bookSlug}`);
  return attributesOf(await response.text(), '[aria-label="Routes in this book"] a', "href");
}

async function adminRouteNames(bookId: number) {
  const { html } = await adminPage(`/admin/books/${bookId}`);
  return textsOf(html, '[aria-label="Routes in this book"] > li a');
}

describe("adding routes to a book", () => {
  it("finds main routes by name and adds the chosen one to the end of the book", async () => {
    const bookId = await insertBook({ slug: "adding", title: "Adding", routes: [{ id: idOf("pennine-way") }] });

    const search = await adminPage(`/admin/books/${bookId}?q=downs`);
    expect(await textsOf(search.html, '[aria-label="Matching routes"] li')).toEqual([
      expect.stringMatching(/^South Downs Way 163\.6 km Add$/),
    ]);

    const { response, location } = await submitAdminForm(`/admin/books/${bookId}?q=downs`, {
      intent: "add-route",
      routeSlug: "south-downs-way",
    });

    expect(response.status).toBe(302);
    expect(location).toBe(`/admin/books/${bookId}?q=downs`);
    expect(await publicRouteLinks("adding")).toEqual(["/routes/pennine-way", "/routes/south-downs-way"]);
    const searchAgain = await adminPage(`/admin/books/${bookId}?q=downs`);
    expect(await textOf(searchAgain.html, '[aria-label="Matching routes"] li')).toMatch(/In this book$/);
  });

  it("refuses a route that's already in the book, or isn't a main route", async () => {
    const bookId = await insertBook({ slug: "refusing", title: "Refusing", routes: [{ id: idOf("cotswold-way") }] });

    const again = await submitAdminForm(`/admin/books/${bookId}`, { intent: "add-route", routeSlug: "cotswold-way" });
    const stage = await submitAdminForm(`/admin/books/${bookId}`, {
      intent: "add-route",
      routeSlug: "west-highland-way-milngavie-to-drymen",
    });

    expect(again.response.status).toBe(400);
    expect(await textOf(again.html, '[role="alert"]')).toBe("Cotswold Way is already in this book.");
    expect(stage.response.status).toBe(400);
    expect(await textOf(stage.html, '[role="alert"]')).toBe("That route isn't a main route in the routes data.");
    expect(await adminRouteNames(bookId)).toEqual(["Cotswold Way"]);
  });

  it("adds nothing to a book that doesn't exist", async () => {
    const { response } = await submitAdminForm("/admin/books/999999", {
      intent: "add-route",
      routeSlug: "south-downs-way",
    });
    const added = await env.CORE_DB.prepare(
      "SELECT count(*) AS rows FROM route_book_routes WHERE book_id = 999999",
    ).first<{ rows: number }>();

    expect(response.status).toBe(400);
    expect(added?.rows).toBe(0);
  });

  it("refuses a route that's already in the book under an aliased old OSM ID", async () => {
    const oldId = "osm:relation:990999";
    await env.CORE_DB.prepare(
      "INSERT OR REPLACE INTO route_aliases (old_id, new_id, created_at) VALUES (?, ?, '2026-12-30T00:00:00Z')",
    )
      .bind(oldId, idOf("cotswold-way"))
      .run();
    const bookId = await insertBook({ slug: "aliased-dup", title: "Aliased dup", routes: [{ id: oldId }] });

    const duplicate = await submitAdminForm(`/admin/books/${bookId}`, {
      intent: "add-route",
      routeSlug: "cotswold-way",
    });

    expect(duplicate.response.status).toBe(400);
    expect(await textOf(duplicate.html, '[role="alert"]')).toBe("Cotswold Way is already in this book.");
  });

  it("responds 404 when removing, moving, or noting a route on a book that doesn't exist", async () => {
    const remove = await submitAdminForm("/admin/books/999999", {
      intent: "remove-route",
      routeId: idOf("south-downs-way"),
    });
    const move = await submitAdminForm("/admin/books/999999", {
      intent: "move-route",
      routeId: idOf("south-downs-way"),
      direction: "up",
    });
    const note = await submitAdminForm("/admin/books/999999", {
      intent: "save-note",
      routeId: idOf("south-downs-way"),
      note: "Hello",
    });

    expect(remove.response.status).toBe(404);
    expect(move.response.status).toBe(404);
    expect(note.response.status).toBe(404);
  });

  it("holds at most 100 routes", async () => {
    const routes = Array.from({ length: 100 }, (_, index) => ({ id: `osm:relation:${800000 + index}` }));
    const bookId = await insertBook({ slug: "full", title: "Full", routes });

    const { response, html } = await submitAdminForm(`/admin/books/${bookId}`, {
      intent: "add-route",
      routeSlug: "south-downs-way",
    });

    expect(response.status).toBe(400);
    expect(await textOf(html, '[role="alert"]')).toBe("A book can have at most 100 routes.");
  });
});

describe("changing a book's routes", () => {
  it("moves a route up or down, and the public page follows the new order", async () => {
    const bookId = await insertBook({
      slug: "reordering",
      title: "Reordering",
      routes: [{ id: idOf("pennine-way") }, { id: idOf("offas-dyke-path") }, { id: idOf("coast-to-coast") }],
    });

    await submitAdminForm(`/admin/books/${bookId}`, {
      intent: "move-route",
      routeId: idOf("coast-to-coast"),
      direction: "up",
    });
    await submitAdminForm(`/admin/books/${bookId}`, {
      intent: "move-route",
      routeId: idOf("pennine-way"),
      direction: "down",
    });

    expect(await publicRouteLinks("reordering")).toEqual([
      "/routes/coast-to-coast",
      "/routes/pennine-way",
      "/routes/offas-dyke-path",
    ]);
  });

  it("removes a route", async () => {
    const bookId = await insertBook({
      slug: "removing",
      title: "Removing",
      routes: [{ id: idOf("pennine-way") }, { id: "osm:relation:1" }],
    });

    await submitAdminForm(`/admin/books/${bookId}`, { intent: "remove-route", routeId: "osm:relation:1" });

    expect(
      await textsOf((await adminPage(`/admin/books/${bookId}`)).html, '[aria-label="Routes in this book"] > li a'),
    ).toEqual(["Pennine Way"]);
  });

  it("gives a route a note that the public page shows, and refuses one that's too long", async () => {
    const bookId = await insertBook({ slug: "noting", title: "Noting", routes: [{ id: idOf("great-glen-way") }] });

    await submitAdminForm(`/admin/books/${bookId}`, {
      intent: "save-note",
      routeId: idOf("great-glen-way"),
      note: "  Coast to coast across the Highlands.  ",
    });
    const tooLong = await submitAdminForm(`/admin/books/${bookId}`, {
      intent: "save-note",
      routeId: idOf("great-glen-way"),
      note: "x".repeat(281),
    });

    const page = await (await exports.default.fetch("https://hiking.test/books/noting")).text();
    expect(await textOf(page, '[aria-label="Routes in this book"] li p')).toBe("Coast to coast across the Highlands.");
    expect(tooLong.response.status).toBe(400);
    expect(await textOf(tooLong.html, '[role="alert"]')).toBe("A note can be at most 280 characters.");
  });
});
