import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

import type { RouteSummary } from "~/lib/route-data";

async function listStages(): Promise<RouteSummary[]> {
  const response = await exports.default.fetch("https://hiking.test/api/routes?kind=stage&limit=50");
  return (await response.json<{ routes: RouteSummary[] }>()).routes;
}

describe("walking times in a list of routes", () => {
  it("are worked out for at most 40 routes a request, so a request stays within the Free plan's 50 subrequests", async () => {
    const first = await listStages();
    const second = await listStages();

    expect(first).toHaveLength(50);
    expect(first.filter((route) => route.walkingSeconds !== null)).toHaveLength(40);
    expect(second.every((route) => route.walkingSeconds !== null)).toBe(true);
  });
});
