import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

import type { RouteDetail, RouteSummary } from "~/lib/route-data";

describe("walking times, as the routes import works them out", () => {
  it("are shown for every route in a long list at once, stages too", async () => {
    const response = await exports.default.fetch("https://hiking.test/api/routes?kind=stage&limit=50");
    const { routes } = await response.json<{ routes: RouteSummary[] }>();

    expect(routes).toHaveLength(50);
    expect(routes.every((route) => route.walkingSeconds !== null && route.walkingSeconds > 0)).toBe(true);
  });

  it("are shown on a route and each of its stages", async () => {
    const response = await exports.default.fetch("https://hiking.test/api/routes/south-downs-way");
    const { route } = await response.json<{ route: RouteDetail }>();

    expect(route.walkingSeconds! / 3600).toBeCloseTo(35.8, 0);
    expect(route.stages.every((stage) => stage.walkingSeconds !== null)).toBe(true);
  });
});
