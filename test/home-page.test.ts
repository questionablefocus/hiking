import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

describe("home page", () => {
  it("is server-rendered with the app name", async () => {
    const response = await exports.default.fetch("https://hiking.test/");
    const html = await response.text();

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/html");
    expect(html).toContain("<title>Hiking: find and plan hikes</title>");
    expect(html).toMatch(/<h1[^>]*>Hiking<\/h1>/);
  });
});

describe("unknown pages", () => {
  it("respond with a 404 page", async () => {
    const response = await exports.default.fetch("https://hiking.test/no-such-page");

    expect(response.status).toBe(404);
    expect(await response.text()).toContain("Page not found");
  });
});
