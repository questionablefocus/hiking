import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

import type { RouteSummary } from "~/lib/route-data";

async function listFiftyStages(): Promise<RouteSummary[]> {
  const response = await exports.default.fetch("https://hiking.test/api/routes?kind=stage&limit=50");
  return (await response.json<{ routes: RouteSummary[] }>()).routes;
}

function withTimes(routes: RouteSummary[]): number {
  return routes.filter((route) => route.walkingSeconds !== null).length;
}

describe("walking times in a long list of routes", () => {
  it("shows them for the first 15 routes at first, and fills in the rest over later requests", async () => {
    const timesShown: number[] = [];
    for (let request = 0; request < 4; request++) {
      // oxlint-disable-next-line no-await-in-loop -- each request fills in more of the cache for the next
      timesShown.push(withTimes(await listFiftyStages()));
    }

    expect(timesShown).toEqual([15, 30, 45, 50]);
  });
});
