import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

import { adminPage } from "./support/admin";
import { textOf, textsOf } from "./support/html";
import { insertBook } from "./support/route-books";
import { seedRoute } from "./support/routes";

describe("previewing a route book in the admin", () => {
  it("shows a draft as its public page would, saying how many routes are left out", async () => {
    const bookId = await insertBook({
      slug: "draft-preview",
      title: "Draft preview",
      area: "England",
      status: "draft",
      intro: "Coming soon.",
      routes: [{ id: seedRoute("cotswold-way").id, note: "Honey-coloured villages." }, { id: "osm:relation:1" }],
    });

    const { response, html } = await adminPage(`/admin/books/${bookId}/preview`);

    expect(response.status).toBe(200);
    expect(await textOf(html, '[role="note"]')).toMatch(
      /^Preview of a draft: only you can see it\. 1 of its routes can't be shown and are left out\./,
    );
    expect(await textOf(html, "article h2")).toBe("Draft preview");
    expect(await textOf(html, "article header p")).toBe("England · 1 route · 165.2 km");
    expect(await textsOf(html, '[aria-label="About this book"] p')).toEqual(["Coming soon."]);
    expect(await textsOf(html, '[aria-label="Routes in this book"] > li')).toEqual([
      expect.stringMatching(/^Cotswold Way .* Honey-coloured villages\.$/),
    ]);
    expect((await exports.default.fetch("https://hiking.test/books/draft-preview")).status).toBe(404);
  });

  it("is linked from the book's editor, and refused without Cloudflare Access's sign-in", async () => {
    const bookId = await insertBook({ slug: "linked-preview", title: "Linked preview", status: "draft" });

    const editor = await adminPage(`/admin/books/${bookId}`);
    const signedOut = await exports.default.fetch(`https://hiking.test/admin/books/${bookId}/preview`);

    expect(editor.html).toContain(`href="/admin/books/${bookId}/preview"`);
    expect(signedOut.status).toBe(403);
    expect(await signedOut.text()).not.toContain("Linked preview");
  });

  it("is not found for a book that doesn't exist", async () => {
    expect((await adminPage("/admin/books/999999/preview")).response.status).toBe(404);
  });
});
