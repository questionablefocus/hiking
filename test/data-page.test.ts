import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

async function fetchPage(path: string) {
  const response = await exports.default.fetch(`https://hiking.test${path}`);
  return { response, html: await response.text() };
}

describe("data sources and licences page", () => {
  it("is server-rendered with the licence notices for every source we use", async () => {
    const { response, html } = await fetchPage("/data");

    expect(response.status).toBe(200);
    expect(html).toContain("<title>Data sources and licences · Hiking</title>");
    expect(html).toContain('href="https://www.openstreetmap.org/copyright"');
    expect(html).toContain('href="https://opendatacommons.org/licenses/odbl/1-0/"');
    expect(html).toContain('href="https://download.geofabrik.de/"');
    expect(html).toContain('href="https://openfreemap.org/"');
    expect(html).toContain('href="https://openmaptiles.org/"');
  });

  it("states that our routes and places data is an ODbL derivative database", async () => {
    const { html } = await fetchPage("/data");

    expect(html).toContain("routes and places database is a Derivative Database of OpenStreetMap");
  });

  it("offers a copy of the derived data on request by email", async () => {
    const { html } = await fetchPage("/data");

    expect(html).toContain("A copy of the derived data is available on request");
    expect(html).toContain('href="mailto:hiking@questionablefocus.com"');
  });

  it("lists elevation as coming soon", async () => {
    const { html } = await fetchPage("/data");

    expect(html).toContain("Coming soon: elevation");
  });

  it("is linked from the home page", async () => {
    const { html } = await fetchPage("/");

    expect(html).toMatch(/<a[^>]*href="\/data"[^>]*>Data sources and licences<\/a>/);
  });
});
