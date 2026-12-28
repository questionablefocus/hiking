import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

import { DATA_REQUEST_EMAIL } from "../app/site-config";

async function fetchPage(path: string) {
  const response = await exports.default.fetch(`https://hiking.test${path}`);
  return { response, html: await response.text() };
}

/** The page's text as a reader sees it: tags (and React's text separators) removed, whitespace collapsed. */
function readableTextOf(html: string): string {
  return html
    .replace(/<[^>]+>/g, "")
    .replaceAll("&#x27;", "'")
    .replace(/\s+/g, " ");
}

describe("data sources and licences page", () => {
  it("is server-rendered with the notice and licence link for each source we use", async () => {
    const { response, html } = await fetchPage("/data");
    const text = readableTextOf(html);

    expect(response.status).toBe(200);
    expect(html).toContain("<title>Data sources and licences · Hiking</title>");
    expect(text).toContain(
      "Route and place data © OpenStreetMap contributors, available under the Open Database License (ODbL) 1.0.",
    );
    expect(html).toContain('href="https://www.openstreetmap.org/copyright"');
    expect(html).toContain('href="https://opendatacommons.org/licenses/odbl/1-0/"');
    expect(text).toContain("built from Geofabrik extracts");
    expect(text).toContain("OpenFreeMap © OpenMapTiles Data from OpenStreetMap.");
  });

  it("states that our routes and places data is an ODbL derivative database", async () => {
    const text = readableTextOf((await fetchPage("/data")).html);

    expect(text).toContain("Hiking's routes and places database is a Derivative Database of OpenStreetMap");
  });

  it("offers a copy of the derived data on request by email", async () => {
    const { html } = await fetchPage("/data");

    expect(readableTextOf(html)).toContain(
      `A copy of the derived data is available on request: email ${DATA_REQUEST_EMAIL}.`,
    );
    expect(html).toContain(`href="mailto:${DATA_REQUEST_EMAIL}"`);
  });

  it("lists elevation as coming soon", async () => {
    const text = readableTextOf((await fetchPage("/data")).html);

    expect(text).toContain("Coming soon: elevation");
    expect(text).toContain("Copernicus WorldDEM-30");
  });

  it("is linked from the home page's credits footer", async () => {
    const { html } = await fetchPage("/");

    expect(readableTextOf(html)).toContain("Map data © OpenStreetMap contributors (ODbL) · Data sources and licences");
    expect(html).toMatch(/<a[^>]*href="\/data"[^>]*>Data sources and licences<\/a>/);
  });
});
