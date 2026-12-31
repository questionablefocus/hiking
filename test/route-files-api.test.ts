import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

import type { RouteGeometry } from "~/lib/route-data";
import type { ElevationProfile } from "~/lib/walking-time";

import { fixtureRoute, insertRoutes } from "./support/routes";

function fetchFromApi(path: string, init?: RequestInit) {
  return exports.default.fetch(`https://hiking.test/api/routes/${path}`, init);
}

async function textsOf(xml: string, selector: string): Promise<string[]> {
  const texts: string[] = [];
  let current = "";
  await new HTMLRewriter()
    .on(selector, {
      element(element) {
        element.onEndTag(() => {
          texts.push(current);
          current = "";
        });
      },
      text(chunk) {
        current += chunk.text;
      },
    })
    .transform(new Response(xml))
    .text();
  return texts;
}

describe("GET /api/routes/:slug/geometry", () => {
  it("returns the route line as GeoJSON, one line per walkable piece", async () => {
    const response = await fetchFromApi("south-west-coast-path/geometry");

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/geo+json");
    const geometry = await response.json<RouteGeometry>();
    expect(geometry.type).toBe("Feature");
    expect(geometry.geometry.type).toBe("MultiLineString");
    expect(geometry.geometry.coordinates).toHaveLength(15);
  });

  it("can be cached, and tells a browser whose copy is current that nothing has changed", async () => {
    const first = await fetchFromApi("south-downs-way/geometry");
    const etag = first.headers.get("etag");
    await first.body?.cancel();

    expect(first.headers.get("cache-control")).toMatch(/public, max-age=\d+/);
    expect(etag).toBeTruthy();
    const revalidated = await fetchFromApi("south-downs-way/geometry", { headers: { "If-None-Match": etag! } });
    expect(revalidated.status).toBe(304);
  });
});

describe("GET /api/routes/:slug/profile", () => {
  it("returns heights every 25 m along the route", async () => {
    const response = await fetchFromApi("south-downs-way/profile");

    expect(response.status).toBe(200);
    const profile = await response.json<ElevationProfile>();
    expect(profile.distances_m.slice(0, 3)).toEqual([0, 25, 50]);
    expect(profile.elevations_m).toHaveLength(profile.distances_m.length);
    expect(profile.distances_m.at(-1)).toBeCloseTo(163575, -3);
  });
});

describe("GET /api/routes/:slug/gpx", () => {
  it("downloads the route as a GPX file named after it, with a deterministic ETag and 304 revalidation", async () => {
    const response = await fetchFromApi("south-downs-way/gpx");
    const etag = response.headers.get("etag");

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/gpx+xml");
    expect(response.headers.get("content-disposition")).toBe('attachment; filename="south-downs-way.gpx"');
    expect(etag).toBeTruthy();
    const gpx = await response.text();
    expect(await textsOf(gpx, "trk > name")).toEqual(["South Downs Way"]);

    const second = await fetchFromApi("south-downs-way/gpx");
    expect(second.headers.get("etag")).toBe(etag);
    expect(await second.text()).toBe(gpx);

    const revalidated = await fetchFromApi("south-downs-way/gpx", { headers: { "If-None-Match": etag! } });
    expect(revalidated.status).toBe(304);
  });

  it("carries the OpenStreetMap and Copernicus licence notices", async () => {
    const gpx = await (await fetchFromApi("south-downs-way/gpx")).text();

    expect(gpx).toContain(
      '<copyright author="OpenStreetMap contributors"><license>https://opendatacommons.org/licenses/odbl/1-0/</license></copyright>',
    );
    const [description] = await textsOf(gpx, "metadata > desc");
    expect(description).toContain("© OpenStreetMap contributors, available under the Open Database License (ODbL) 1.0");
    expect(description).toContain("Elevation produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014");
    expect(description).toContain("do not incur any liability for any use of the Copernicus WorldDEM-30");
    expect(gpx).toContain(
      '<link href="https://hiking.questionablefocus.com/data"><text>Data sources and licences</text></link>',
    );
  });

  it("has a track segment per walkable piece, with heights from the elevation profile", async () => {
    const gpx = await (await fetchFromApi("south-west-coast-path/gpx")).text();

    expect(gpx.match(/<trkseg>/g)).toHaveLength(15);
    const heights = (await textsOf(gpx, "trkpt > ele")).map(Number);
    expect(heights.length).toBeGreaterThan(9000);
    expect(Math.min(...heights)).toBeGreaterThanOrEqual(-5);
    expect(Math.max(...heights)).toBeLessThanOrEqual(330);
  });

  it("escapes route names so they can't break the file", async () => {
    await insertRoutes([
      fixtureRoute({ id: "osm:relation:900020", slug: "dales-and-moors", name: 'Dales & <Moors> "Way"' }),
    ]);

    const gpx = await (await fetchFromApi("dales-and-moors/gpx")).text();

    expect(gpx).toContain("<name>Dales &amp; &lt;Moors&gt; &quot;Way&quot;</name>");
    expect(await textsOf(gpx, "trk > name")).toEqual(["Dales &amp; &lt;Moors&gt; &quot;Way&quot;"]);
  });
});

describe.each(["geometry", "profile", "gpx"])("GET /api/routes/:slug/%s", (file) => {
  it("responds 404 with Cache-Control: no-store for a route that doesn't exist", async () => {
    const response = await fetchFromApi(`no-such-route/${file}`);

    expect(response.status).toBe(404);
    expect(response.headers.get("cache-control")).toBe("no-store");
  });
});
