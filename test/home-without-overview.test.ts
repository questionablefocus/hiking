import { env, exports } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";

beforeAll(async () => {
  await env.ASSETS_BUCKET.delete("overview/current.json");
});

describe("the home page before the routes import has written an overview", () => {
  it("still opens, and says the routes will be browsable after the next import", async () => {
    const response = await exports.default.fetch("https://hiking.test/");
    const html = await response.text();

    expect(response.status).toBe(200);
    expect(html).toContain("The routes aren&#x27;t ready to browse yet");
    expect(html).toContain('data-testid="map"');
  });
});
