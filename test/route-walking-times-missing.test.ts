import { env, exports } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";

import type { RouteSummary } from "~/lib/route-data";

beforeAll(async () => {
  const pointer = await (await env.ASSETS_BUCKET.get("overview/current.json"))!.json<Record<string, string>>();
  await env.ASSETS_BUCKET.put(
    "overview/current.json",
    JSON.stringify({ routes: pointer.routes, lines: pointer.lines }),
  );
});

describe("walking times before the overview has them", () => {
  it("are left out, and everything else still works", async () => {
    const response = await exports.default.fetch("https://hiking.test/api/routes?q=south+downs");
    const { routes } = await response.json<{ routes: RouteSummary[] }>();

    expect(response.status).toBe(200);
    expect(routes[0].slug).toBe("south-downs-way");
    expect(routes[0].walkingSeconds).toBeNull();
    expect((await exports.default.fetch("https://hiking.test/routes/south-downs-way")).status).toBe(200);
  });
});
