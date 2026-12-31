import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it } from "vitest";

import { seedRouteId } from "./support/routes";
import { fetchWithoutFollowing, SITE } from "./support/site";

async function recordOldSlug(oldSlug: string, routeId: string) {
  await env.CORE_DB.prepare(
    "INSERT OR REPLACE INTO route_slug_aliases (old_slug, route_id, created_at) VALUES (?, ?, '2026-12-28T16:22:34Z')",
  )
    .bind(oldSlug, routeId)
    .run();
}

afterEach(async () => {
  await env.CORE_DB.exec("DELETE FROM route_slug_aliases");
});

describe("a route renamed in OpenStreetMap", () => {
  it("redirects its old page and planner addresses permanently to the new one, keeping the query string", async () => {
    await recordOldSlug("west-highland-way-old-name", seedRouteId("west-highland-way"));

    const page = await fetchWithoutFollowing("/routes/west-highland-way-old-name?from=share");
    expect(page.status).toBe(301);
    expect(page.headers.get("location")).toBe(`${SITE}/routes/west-highland-way?from=share`);

    const planner = await fetchWithoutFollowing("/routes/west-highland-way-old-name/plan?from=abc");
    expect(planner.status).toBe(301);
    expect(planner.headers.get("location")).toBe(`${SITE}/routes/west-highland-way/plan?from=abc`);
  });

  it.each(["", "/geometry", "/profile", "/gpx", "/places?radius=2000&categories=campsite"])(
    "redirects the API at the old slug (%s) to the same resource under the new slug",
    async (resource) => {
      await recordOldSlug("south-downs-way-old-name", seedRouteId("south-downs-way"));

      const response = await fetchWithoutFollowing(`/api/routes/south-downs-way-old-name${resource}`);

      expect(response.status).toBe(301);
      expect(response.headers.get("location")).toBe(`${SITE}/api/routes/south-downs-way${resource}`);
    },
  );

  it("redirects case-insensitive /Routes/ addresses permanently to the new slug", async () => {
    await recordOldSlug("west-highland-way-old-name", seedRouteId("west-highland-way"));

    const response = await fetchWithoutFollowing("/Routes/west-highland-way-old-name?from=share");

    expect(response.status).toBe(301);
    expect(response.headers.get("location")).toBe(`${SITE}/Routes/west-highland-way?from=share`);
  });

  it("is not found once the route it pointed at has left the import, with no-store on API 404s", async () => {
    await recordOldSlug("a-route-that-was-removed", "osm:relation:1");

    expect((await fetchWithoutFollowing("/routes/a-route-that-was-removed")).status).toBe(404);
    const api404 = await fetchWithoutFollowing("/api/routes/a-route-that-was-removed");
    expect(api404.status).toBe(404);
    expect(api404.headers.get("cache-control")).toBe("no-store");
  });
});
