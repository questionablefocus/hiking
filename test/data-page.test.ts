import { env, exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

import { CURRENT_BASEMAP_BUILD_KEY } from "../app/lib/basemap-build";
import { DATA_REQUEST_EMAIL } from "../app/site-config";
import { attributesOf, textOf } from "./support/html";

async function recordImportRun(
  database: D1Database,
  dataset: string,
  sourceTimestamp: string | null,
  finishedAt: string,
) {
  await database
    .prepare(
      `INSERT INTO import_runs (dataset, source, source_timestamp, started_at, finished_at, row_count, status)
       VALUES (?, 'geofabrik:europe/united-kingdom', ?, ?, ?, 99, 'succeeded')`,
    )
    .bind(dataset, sourceTimestamp, finishedAt, finishedAt)
    .run();
}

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
    expect(response.headers.get("Cache-Control")).toMatch(/public, max-age=\d+/);
    expect(html).toContain("<title>Data sources and licences · Hiking</title>");
    expect(text).toContain(
      "Route and place data © OpenStreetMap contributors, available under the Open Database License (ODbL) 1.0.",
    );
    expect(html).toContain('href="https://www.openstreetmap.org/copyright"');
    expect(html).toContain('href="https://opendatacommons.org/licenses/odbl/1-0/"');
    expect(text).toContain("built from Geofabrik extracts");
    expect(text).toContain("OpenFreeMap © OpenMapTiles Data from OpenStreetMap.");
  });

  it("credits Protomaps, and the build it serves, when the Protomaps basemap is on", async () => {
    await env.ASSETS_BUCKET.put(
      CURRENT_BASEMAP_BUILD_KEY,
      JSON.stringify({
        build: "20261228",
        archiveKey: "basemap/uk-20261228.pmtiles",
        archiveBytes: 1,
        assetsCommit: "x",
      }),
    );

    const text = readableTextOf((await fetchPage("/data?basemap=protomaps")).html);

    expect(text).toContain("Protomaps © OpenStreetMap.");
    expect(text).toContain("Map tiles from the Protomaps basemap (the daily build of 28 December 2026)");
    expect(text).toContain("SIL Open Font License");
    expect(text).not.toContain("OpenMapTiles");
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

  it("gives the full Copernicus notice for the elevation data, with its liability disclaimer and what uses it", async () => {
    const text = readableTextOf((await fetchPage("/data")).html);

    expect(text).toContain(
      "Produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved. The organisations in charge of the Copernicus programme by law or by delegation do not incur any liability for any use of the Copernicus WorldDEM-30.",
    );
    expect(text).toContain(
      "The elevation profiles, ascent and descent figures on this site, and the walking times, are worked out from it.",
    );
  });

  it("says which extract each dataset was built from and when it was imported", async () => {
    await recordImportRun(env.CORE_DB, "routes", "2026-12-27T21:21:02Z", "2026-12-28T16:40:11Z");
    await recordImportRun(env.CORE_DB, "routes", "2026-12-20T21:00:00Z", "2026-12-21T05:30:00Z");
    await recordImportRun(env.PLACES_GB_DB, "places", null, "2026-12-28T15:02:00Z");

    const text = readableTextOf((await fetchPage("/data")).html);

    expect(text).toContain(
      "Routes built from the Geofabrik europe/united-kingdom extract dated 27 December 2026, imported 28 December 2026.",
    );
    expect(text).toContain(
      "Places to stay and other points of interest built from the Geofabrik europe/united-kingdom extract, imported 28 December 2026.",
    );
  });

  it("lists the routes imported from each config: the UK's extract and the extracts abroad", async () => {
    await recordImportRun(env.CORE_DB, "routes", "2026-12-27T21:21:02Z", "2026-12-28T16:40:11Z");
    await env.CORE_DB.prepare(
      `INSERT INTO import_runs (dataset, source, source_timestamp, started_at, finished_at, row_count, status)
       VALUES ('routes', 'geofabrik:europe/portugal + geofabrik:europe/spain/galicia + geofabrik:europe/switzerland',
               '2026-12-29T21:00:00Z', '2026-12-30T05:17:00Z', '2026-12-30T05:30:00Z', 160, 'succeeded')`,
    ).run();

    const text = readableTextOf((await fetchPage("/data")).html);

    expect(text).toContain("Routes built from 3 Geofabrik extracts dated 29 December 2026, imported 30 December 2026.");
    expect(text).toContain(
      "Routes built from the Geofabrik europe/united-kingdom extract dated 27 December 2026, imported 28 December 2026.",
    );
  });

  it("keeps showing the last succeeded import even after more than 14 days of partial catch-up runs", async () => {
    await env.PLACES_GB_DB.exec("DELETE FROM import_runs");
    await recordImportRun(env.PLACES_GB_DB, "places", "2026-12-01T00:00:00Z", "2026-12-01T05:00:00Z");
    await env.PLACES_GB_DB.prepare(
      `INSERT INTO import_runs (dataset, source, source_timestamp, started_at, finished_at, row_count, status)
       VALUES ('places', 'geofabrik:europe/spain', NULL, '2026-12-25T05:00:00Z', '2026-12-25T05:10:00Z', 50, 'partial')`,
    ).run();

    const text = readableTextOf((await fetchPage("/data")).html);

    expect(text).toContain(
      "Places to stay and other points of interest built from the Geofabrik europe/united-kingdom extract dated 1 December 2026, imported 1 December 2026.",
    );
  });

  it("says when a dataset hasn't been imported yet", async () => {
    await Promise.all([env.CORE_DB.exec("DELETE FROM import_runs"), env.PLACES_GB_DB.exec("DELETE FROM import_runs")]);

    const text = readableTextOf((await fetchPage("/data")).html);

    expect(text).toContain("Routes: not imported yet.");
    expect(text).toContain("Places to stay and other points of interest: not imported yet.");
  });
});

describe("the data credits on pages without a map", () => {
  it.each([
    ["the route books page", "/books"],
    ["the data sources and licences page", "/data"],
    ["a page that isn't found", "/books/no-such-book"],
  ])("end %s, crediting OpenStreetMap and Copernicus and linking to the sources", async (_, path) => {
    const { html } = await fetchPage(path);

    expect(await textOf(html, 'footer[aria-label="Data credits"]')).toBe(
      "© OpenStreetMap · Elevation: Copernicus · Sources and licences",
    );
    expect(await attributesOf(html, 'footer[aria-label="Data credits"] a', "href")).toEqual([
      "https://www.openstreetmap.org/copyright",
      "/data",
    ]);
  });
});
