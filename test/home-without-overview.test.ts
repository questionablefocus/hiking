import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";

import { attributeOf, textOf } from "./support/html";
import { fetchPage } from "./support/site";

beforeAll(async () => {
  await env.ASSETS_BUCKET.delete("overview/current.json");
});

describe("the home page before the routes import has written an overview", () => {
  it("still opens, and says the routes will be browsable after the next import", async () => {
    const { response, html } = await fetchPage("/");

    expect(response.status).toBe(200);
    expect(await textOf(html, '[aria-label="Route panel"]')).toContain("The routes aren't ready to browse yet");
    expect(await attributeOf(html, '[data-testid="map"]', "data-testid")).toBe("map");
  });
});

describe("the home page's notice that the routes aren't ready", () => {
  it("is never kept in the page cache", async () => {
    const { response } = await fetchPage("/");

    expect(response.headers.get("Cache-Control")).toBe("no-store");
  });
});
