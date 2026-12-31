import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";

import { CURRENT_BASEMAP_BUILD_KEY } from "~/lib/basemap-build";
import { DATA_REQUEST_EMAIL } from "~/site-config";

import { attributeOf, attributesOf, textOf } from "./support/html";
import { recordImportRun } from "./support/import-runs";
import { fetchPage } from "./support/site";

beforeEach(async () => {
  await Promise.all([
    env.CORE_DB.exec("DELETE FROM import_runs"),
    env.PLACES_GB_DB.exec("DELETE FROM import_runs"),
    env.ASSETS_BUCKET.delete(CURRENT_BASEMAP_BUILD_KEY),
  ]);
});

describe("data sources and licences page", () => {
  it("is server-rendered with the notice and licence link for each source we use", async () => {
    const { response, html } = await fetchPage("/data");
    const text = await textOf(html, "main");

    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toMatch(/public, max-age=\d+/);
    expect(await textOf(html, "title")).toBe("Data sources and licences · Hiking");
    expect(text).toContain(
      "Route and place data © OpenStreetMap contributors, available under the Open Database License (ODbL) 1.0.",
    );
    expect(await attributeOf(html, 'a[href="https://www.openstreetmap.org/copyright"]', "href")).toBeTruthy();
    expect(await attributeOf(html, 'a[href="https://opendatacommons.org/licenses/odbl/1-0/"]', "href")).toBeTruthy();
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

    const text = await textOf((await fetchPage("/data?basemap=protomaps")).html, "main");

    expect(text).toContain("Protomaps © OpenStreetMap.");
    expect(text).toContain("Map tiles from the Protomaps basemap (the daily build of 28 December 2026)");
    expect(text).toContain("SIL Open Font License");
    expect(text).not.toContain("OpenMapTiles");
  });

  it("states that our routes and places data is an ODbL derivative database", async () => {
    const text = await textOf((await fetchPage("/data")).html, "main");

    expect(text).toContain("Hiking's routes and places database is a Derivative Database of OpenStreetMap");
  });

  it("offers a copy of the derived data on request by email", async () => {
    const { html } = await fetchPage("/data");

    expect(await textOf(html, "main")).toContain(
      `A copy of the derived data is available on request: email ${DATA_REQUEST_EMAIL}.`,
    );
    expect(await attributeOf(html, `a[href="mailto:${DATA_REQUEST_EMAIL}"]`, "href")).toBe(
      `mailto:${DATA_REQUEST_EMAIL}`,
    );
  });

  it("gives the full Copernicus notice for the elevation data, with its liability disclaimer and what uses it", async () => {
    const text = await textOf((await fetchPage("/data")).html, "main");

    expect(text).toContain(
      "Produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved. The organisations in charge of the Copernicus programme by law or by delegation do not incur any liability for any use of the Copernicus WorldDEM-30.",
    );
    expect(text).toContain(
      "The elevation profiles, ascent and descent figures on this site, and the walking times, are worked out from it.",
    );
  });

  it("says which extract each dataset was built from and when it was imported", async () => {
    await recordImportRun(env.CORE_DB, {
      dataset: "routes",
      sourceTimestamp: "2026-12-27T21:21:02Z",
      finishedAt: "2026-12-28T16:40:11Z",
    });
    await recordImportRun(env.CORE_DB, {
      dataset: "routes",
      sourceTimestamp: "2026-12-20T21:00:00Z",
      finishedAt: "2026-12-21T05:30:00Z",
    });
    await recordImportRun(env.PLACES_GB_DB, {
      dataset: "places",
      finishedAt: "2026-12-28T15:02:00Z",
    });

    const text = await textOf((await fetchPage("/data")).html, "main");

    expect(text).toContain(
      "Routes built from the Geofabrik europe/united-kingdom extract dated 27 December 2026, imported 28 December 2026.",
    );
    expect(text).toContain(
      "Places to stay and other points of interest built from the Geofabrik europe/united-kingdom extract, imported 28 December 2026.",
    );
  });

  it("lists the routes imported from each config: the UK's extract and the extracts abroad", async () => {
    await recordImportRun(env.CORE_DB, {
      dataset: "routes",
      sourceTimestamp: "2026-12-27T21:21:02Z",
      finishedAt: "2026-12-28T16:40:11Z",
    });
    await recordImportRun(env.CORE_DB, {
      dataset: "routes",
      source: "geofabrik:europe/portugal + geofabrik:europe/spain/galicia + geofabrik:europe/switzerland",
      sourceTimestamp: "2026-12-29T21:00:00Z",
      startedAt: "2026-12-30T05:17:00Z",
      finishedAt: "2026-12-30T05:30:00Z",
      rowCount: 160,
    });

    const text = await textOf((await fetchPage("/data")).html, "main");

    expect(text).toContain("Routes built from 3 Geofabrik extracts dated 29 December 2026, imported 30 December 2026.");
    expect(text).toContain(
      "Routes built from the Geofabrik europe/united-kingdom extract dated 27 December 2026, imported 28 December 2026.",
    );
  });

  it("keeps showing the last succeeded import even after more than 14 days of partial catch-up runs", async () => {
    await recordImportRun(env.PLACES_GB_DB, {
      dataset: "places",
      sourceTimestamp: "2026-12-01T00:00:00Z",
      finishedAt: "2026-12-01T05:00:00Z",
    });
    await recordImportRun(env.PLACES_GB_DB, {
      dataset: "places",
      source: "geofabrik:europe/spain",
      startedAt: "2026-12-25T05:00:00Z",
      finishedAt: "2026-12-25T05:10:00Z",
      rowCount: 50,
      status: "partial",
    });

    const text = await textOf((await fetchPage("/data")).html, "main");

    expect(text).toContain(
      "Places to stay and other points of interest built from the Geofabrik europe/united-kingdom extract dated 1 December 2026, imported 1 December 2026.",
    );
  });

  it("says when a dataset hasn't been imported yet", async () => {
    const text = await textOf((await fetchPage("/data")).html, "main");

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
