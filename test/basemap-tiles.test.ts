import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";

import { type BasemapBuild, CURRENT_BASEMAP_BUILD_KEY } from "~/lib/basemap-build";

// Three tiles around Ditchling Beacon on the South Downs, zoom 13–14, cut from a real Protomaps build.
import fixtureArchiveDataUrl from "../fixtures/basemap/ditchling-beacon.pmtiles?inline";
import { fetchFromSite, SITE } from "./support/site";

const FIXTURE_BUILD: BasemapBuild = {
  build: "20261228",
  archiveKey: "basemap/uk-20261228.pmtiles",
  archiveBytes: 14727,
  assetsCommit: "028c18f713baecad011301ff7a69acc39bcc2ae7",
};
const TILE_WITH_DATA = "13/4093/2746";
const EMPTY_TILE_IN_RANGE = "14/8187/5493";

function bytesOfDataUrl(dataUrl: string): Uint8Array {
  return Uint8Array.from(atob(dataUrl.split(",")[1]), (character) => character.charCodeAt(0));
}

async function publishFixtureBasemap() {
  await env.ASSETS_BUCKET.put(FIXTURE_BUILD.archiveKey, bytesOfDataUrl(fixtureArchiveDataUrl));
  await env.ASSETS_BUCKET.put(CURRENT_BASEMAP_BUILD_KEY, JSON.stringify(FIXTURE_BUILD));
}

describe("basemap tiles", () => {
  it("are not found before a basemap is published", async () => {
    const [tileJson, tile] = await Promise.all([
      fetchFromSite("/tiles/basemap.json"),
      fetchFromSite(`/tiles/basemap/${TILE_WITH_DATA}.mvt`),
    ]);

    expect(tileJson.status).toBe(404);
    expect(tile.status).toBe(404);
  });

  it("rejects non-GET/HEAD methods with 405 and Allow: GET, HEAD", async () => {
    const response = await fetchFromSite("/tiles/basemap.json", { method: "POST" });

    expect(response.status).toBe(405);
    expect(response.headers.get("Allow")).toBe("GET, HEAD");
  });

  describe("once a build is published", () => {
    beforeAll(publishFixtureBasemap);

    it("are described by TileJSON, with tile URLs that name the build, and support HEAD", async () => {
      const response = await fetchFromSite("/tiles/basemap.json");
      const tileJson = await response.json<Record<string, unknown>>();

      expect(response.status).toBe(200);
      expect(response.headers.get("Cache-Control")).toBe("public, max-age=3600, stale-while-revalidate=86400");
      expect(tileJson).toMatchObject({
        tilejson: "3.0.0",
        tiles: [`${SITE}/tiles/basemap/{z}/{x}/{y}.mvt?v=20261228`],
        minzoom: 13,
        maxzoom: 14,
        bounds: [-0.112, 50.9, -0.108, 50.903],
      });
      expect(tileJson.attribution).toContain("OpenStreetMap");
      expect(tileJson.vector_layers).toEqual(expect.arrayContaining([expect.objectContaining({ id: "roads" })]));

      const head = await fetchFromSite("/tiles/basemap.json", { method: "HEAD" });
      expect(head.status).toBe(200);
      expect(head.headers.get("Cache-Control")).toBe("public, max-age=3600, stale-while-revalidate=86400");
    });

    it("serve an uncompressed vector tile, cacheable for good at the URL that names the build, and support HEAD", async () => {
      const response = await fetchFromSite(`/tiles/basemap/${TILE_WITH_DATA}.mvt?v=20261228`);
      const tile = new Uint8Array(await response.arrayBuffer());

      expect(response.status).toBe(200);
      expect(response.headers.get("Content-Type")).toBe("application/x-protobuf");
      expect(response.headers.get("Cache-Control")).toBe("public, max-age=31536000, immutable");
      expect([tile[0], tile[1]]).not.toEqual([0x1f, 0x8b]); // not gzipped
      expect(new TextDecoder().decode(tile)).toContain("roads");

      const head = await fetchFromSite(`/tiles/basemap/${TILE_WITH_DATA}.mvt?v=20261228`, { method: "HEAD" });
      expect(head.status).toBe(200);
      expect(head.headers.get("Content-Type")).toBe("application/x-protobuf");
      expect(head.headers.get("Cache-Control")).toBe("public, max-age=31536000, immutable");
    });

    it("serve the same tile for a day at a URL without the build or with an outdated build", async () => {
      const [versioned, unversioned, outdated] = await Promise.all([
        fetchFromSite(`/tiles/basemap/${TILE_WITH_DATA}.mvt?v=20261228`),
        fetchFromSite(`/tiles/basemap/${TILE_WITH_DATA}.mvt`),
        fetchFromSite(`/tiles/basemap/${TILE_WITH_DATA}.mvt?v=oldbuild`),
      ]);
      const expectedBytes = await versioned.arrayBuffer();

      expect(unversioned.status).toBe(200);
      expect(unversioned.headers.get("Cache-Control")).toBe("public, max-age=86400");
      expect(await unversioned.arrayBuffer()).toEqual(expectedBytes);

      expect(outdated.status).toBe(200);
      expect(outdated.headers.get("Cache-Control")).toBe("public, max-age=86400");
      expect(await outdated.arrayBuffer()).toEqual(expectedBytes);
    });

    it("answer 204 No Content where the archive has no tile", async () => {
      const response = await fetchFromSite(`/tiles/basemap/${EMPTY_TILE_IN_RANGE}.mvt?v=20261228`);

      expect(response.status).toBe(204);
      expect(await response.text()).toBe("");
    });

    it("answer 404 outside the archive's zoom levels and the tile grid", async () => {
      const responses = await Promise.all(
        ["/tiles/basemap/12/2046/1373.mvt", "/tiles/basemap/15/16374/10985.mvt", "/tiles/basemap/13/8192/2746.mvt"].map(
          (path) => fetchFromSite(path),
        ),
      );

      expect(responses.map(({ status }) => status)).toEqual([404, 404, 404]);
    });
  });
});

describe("basemap fonts and sprites", () => {
  beforeAll(async () => {
    await env.ASSETS_BUCKET.put("basemap/assets/fonts/Noto Sans Regular/0-255.pbf", new Uint8Array([1, 2, 3]), {
      httpMetadata: { contentType: "application/x-protobuf" },
    });
  });

  it("are served from R2 at the paths the style asks for, ignoring query strings and supporting HEAD", async () => {
    const response = await fetchFromSite("/tiles/basemap/assets/fonts/Noto%20Sans%20Regular/0-255.pbf");

    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("application/x-protobuf");
    expect(response.headers.get("Cache-Control")).toBe("public, max-age=604800, stale-while-revalidate=2592000");
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]));

    // Overwrite in R2: a query-string variant still hits the canonical cached entry.
    await env.ASSETS_BUCKET.put("basemap/assets/fonts/Noto Sans Regular/0-255.pbf", new Uint8Array([9, 9, 9]), {
      httpMetadata: { contentType: "application/x-protobuf", cacheControl: "no-store" },
    });
    const withQuery = await fetchFromSite("/tiles/basemap/assets/fonts/Noto%20Sans%20Regular/0-255.pbf?junk=1");
    expect(withQuery.status).toBe(200);
    expect(new Uint8Array(await withQuery.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]));

    const head = await fetchFromSite("/tiles/basemap/assets/fonts/Noto%20Sans%20Regular/0-255.pbf", { method: "HEAD" });
    expect(head.status).toBe(200);
    expect(head.headers.get("Content-Type")).toBe("application/x-protobuf");
    expect(head.headers.get("Cache-Control")).toBe("public, max-age=604800, stale-while-revalidate=2592000");
    expect(await head.text()).toBe("");
  });

  it("enforces the asset Cache-Control even if R2 object metadata carried another value", async () => {
    await env.ASSETS_BUCKET.put("basemap/assets/sprites/v4/custom-cc.json", "{}", {
      httpMetadata: { contentType: "application/json", cacheControl: "private, no-store" },
    });

    const response = await fetchFromSite("/tiles/basemap/assets/sprites/v4/custom-cc.json");
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("public, max-age=604800, stale-while-revalidate=2592000");
  });

  it("are not found when R2 doesn't have them, or for traversal / malformed percent-encoding", async () => {
    const paths = [
      "/tiles/basemap/assets/sprites/v4/missing.json",
      "/tiles/basemap/assets/..%2Fcurrent.json",
      "/tiles/basemap/assets/%ZZinvalid",
    ];
    for (const path of paths) {
      // oxlint-disable-next-line no-await-in-loop -- a handful of edge paths
      expect((await fetchFromSite(path)).status).toBe(404);
      // oxlint-disable-next-line no-await-in-loop -- a handful of edge paths
      expect((await fetchFromSite(path, { method: "HEAD" })).status).toBe(404);
    }
  });
});
