import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it } from "vitest";

import type { RouteGeometry } from "~/lib/route-data";
import type { ElevationProfile } from "~/lib/walking-time";
import { SITE_ORIGIN } from "~/site-config";

import { parseGpx } from "./support/gpx";
import { fixtureRoute, insertRoutes } from "./support/routes";
import { fetchFromSite } from "./support/site";

function fetchFromApi(path: string, init?: RequestInit) {
  return fetchFromSite(`/api/routes/${path}`, init);
}

afterEach(async () => {
  await env.CORE_DB.prepare("DELETE FROM routes WHERE id = 'osm:relation:900020'").run();
});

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
  it("downloads the route as a well-formed GPX 1.1 file named after it, with a deterministic ETag and 304 revalidation", async () => {
    const response = await fetchFromApi("south-downs-way/gpx");
    const etag = response.headers.get("etag");

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/gpx+xml");
    expect(response.headers.get("content-disposition")).toBe('attachment; filename="south-downs-way.gpx"');
    expect(etag).toBeTruthy();
    const xml = await response.text();
    const gpx = parseGpx(xml);
    expect(gpx.version).toBe("1.1");
    expect(gpx.xmlns).toBe("http://www.topografix.com/GPX/1/1");
    expect(gpx.tracks.map((track) => track.name)).toEqual(["South Downs Way"]);

    const second = await fetchFromApi("south-downs-way/gpx");
    expect(second.headers.get("etag")).toBe(etag);
    expect(await second.text()).toBe(xml);

    const revalidated = await fetchFromApi("south-downs-way/gpx", { headers: { "If-None-Match": etag! } });
    expect(revalidated.status).toBe(304);
  });

  it("carries the OpenStreetMap and Copernicus licence notices", async () => {
    const gpx = parseGpx(await (await fetchFromApi("south-downs-way/gpx")).text());

    expect(gpx.metadata.copyrightAuthor).toBe("OpenStreetMap contributors");
    expect(gpx.metadata.license).toBe("https://opendatacommons.org/licenses/odbl/1-0/");
    expect(gpx.metadata.desc).toContain(
      "© OpenStreetMap contributors, available under the Open Database License (ODbL) 1.0",
    );
    expect(gpx.metadata.desc).toContain("Elevation produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014");
    expect(gpx.metadata.desc).toContain("do not incur any liability for any use of the Copernicus WorldDEM-30");
    expect(gpx.metadata.links).toContainEqual({
      href: `${SITE_ORIGIN}/data`,
      text: "Data sources and licences",
    });
  });

  it("has a track segment per walkable piece, with finite heights from the elevation profile", async () => {
    const gpx = parseGpx(await (await fetchFromApi("south-west-coast-path/gpx")).text());

    expect(gpx.tracks).toHaveLength(1);
    expect(gpx.tracks[0].segments).toHaveLength(15);
    const heights = gpx.tracks[0].segments.flatMap((segment) => segment.map((point) => point.ele!));
    expect(heights.length).toBeGreaterThan(9000);
    expect(Math.min(...heights)).toBeGreaterThanOrEqual(-5);
    expect(Math.max(...heights)).toBeLessThanOrEqual(330);
  });

  it("escapes route names and strips control characters so they can't break the XML", async () => {
    await insertRoutes([
      fixtureRoute({ id: "osm:relation:900020", slug: "dales-and-moors", name: 'Dales & <Moors> "Way"\u0007' }),
    ]);

    const xml = await (await fetchFromApi("dales-and-moors/gpx")).text();
    const gpx = parseGpx(xml);

    expect(gpx.tracks.map((track) => track.name)).toEqual(['Dales & <Moors> "Way"']);
    expect(gpx.metadata.name).toBe('Dales & <Moors> "Way"');
  });
});

describe.each(["geometry", "profile", "gpx"])("GET /api/routes/:slug/%s", (file) => {
  it("responds 404 with Cache-Control: no-store for a route that doesn't exist", async () => {
    const response = await fetchFromApi(`no-such-route/${file}`);

    expect(response.status).toBe(404);
    expect(response.headers.get("cache-control")).toBe("no-store");
  });
});
