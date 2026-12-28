import { env, exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

import { seedRoute } from "./support/routes";

async function recordOldSlug(oldSlug: string, routeId: string) {
  await env.CORE_DB.prepare(
    "INSERT OR REPLACE INTO route_slug_aliases (old_slug, route_id, created_at) VALUES (?, ?, '2026-12-28T16:22:34Z')",
  )
    .bind(oldSlug, routeId)
    .run();
}

function fetchWithoutFollowing(path: string) {
  return exports.default.fetch(`https://hiking.test${path}`, { redirect: "manual" });
}

describe("a route renamed in OpenStreetMap", () => {
  it("redirects its old page address permanently to the new one, keeping the query string", async () => {
    await recordOldSlug("west-highland-way-old-name", seedRoute("west-highland-way").id);

    const response = await fetchWithoutFollowing("/routes/west-highland-way-old-name?from=share");

    expect(response.status).toBe(301);
    expect(response.headers.get("location")).toBe("https://hiking.test/routes/west-highland-way?from=share");
  });

  it.each(["", "/geometry", "/profile", "/gpx"])(
    "redirects the API at the old slug (%s) to the same resource under the new slug",
    async (resource) => {
      await recordOldSlug("south-downs-way-old-name", seedRoute("south-downs-way").id);

      const response = await fetchWithoutFollowing(`/api/routes/south-downs-way-old-name${resource}`);

      expect(response.status).toBe(301);
      expect(response.headers.get("location")).toBe(`https://hiking.test/api/routes/south-downs-way${resource}`);
    },
  );

  it("is not found once the route it pointed at has left the import", async () => {
    await recordOldSlug("a-route-that-was-removed", "osm:relation:1");

    expect((await fetchWithoutFollowing("/routes/a-route-that-was-removed")).status).toBe(404);
    expect((await fetchWithoutFollowing("/api/routes/a-route-that-was-removed")).status).toBe(404);
  });
});
