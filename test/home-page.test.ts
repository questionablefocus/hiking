import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

async function fetchHomePage() {
  const response = await exports.default.fetch("https://hiking.test/");
  return { response, html: await response.text() };
}

async function checkedDistanceUnitsIn(html: string): Promise<string[]> {
  const checkedUnits: string[] = [];
  await new HTMLRewriter()
    .on('input[name="distance-units"][checked]', {
      element(input) {
        checkedUnits.push(input.getAttribute("value") ?? "");
      },
    })
    .transform(new Response(html))
    .text();
  return checkedUnits;
}

describe("home page", () => {
  it("is server-rendered with the app name, the map and the route panel", async () => {
    const { response, html } = await fetchHomePage();

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/html");
    expect(html).toContain("<title>Hiking: find and plan hikes</title>");
    expect(html).toMatch(/<h1[^>]*>Hiking<\/h1>/);
    expect(html).toContain('data-testid="map"');
    expect(html).toContain("Search routes");
  });

  it("uses kilometres until the visitor chooses otherwise", async () => {
    const { html } = await fetchHomePage();

    expect(html).toContain("Distances will be shown in kilometres.");
    expect(await checkedDistanceUnitsIn(html)).toEqual(["km"]);
  });
});

describe("unknown pages", () => {
  it("respond with a 404 page", async () => {
    const response = await exports.default.fetch("https://hiking.test/no-such-page");

    expect(response.status).toBe(404);
    expect(await response.text()).toContain("Page not found");
  });
});
