import { exports } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";

/** Rows one category's lookup on the South Downs Way at 2 km may read: 240 measured on the local seed, plus margin. */
const ONE_CATEGORY_READ_BUDGET = 300;
/** The same, but only within 3 km either way of one night's stop: 14 measured locally, plus margin. */
const NEAR_A_NIGHT_READ_BUDGET = 30;

interface PlacesLookup {
  route: string;
  categories: string;
  cache: "hit" | "miss";
  rowsRead: number;
}

/** The places lookups logged while `act` runs: one line each, with the D1 rows read (PLAN 1.14). */
async function placesLookupsDuring(act: () => Promise<unknown>): Promise<PlacesLookup[]> {
  const log = vi.spyOn(console, "log");
  await act();
  return log.mock.calls.flatMap(([line]) => {
    if (typeof line !== "string" || !line.startsWith("{")) return [];
    const entry = JSON.parse(line) as PlacesLookup & { event?: string };
    return entry.event === "places-along-route" ? [entry] : [];
  });
}

function fetchFromWorker(path: string) {
  return exports.default.fetch(`https://hiking.test${path}`).then((response) => response.text());
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("D1 reads for places along a route (PLAN 1.14)", () => {
  it("opening a route page looks up no places", async () => {
    const lookups = await placesLookupsDuring(() => fetchFromWorker("/routes/south-downs-way"));

    expect(lookups).toEqual([]);
  });

  it(`reads fewer than ${ONE_CATEGORY_READ_BUDGET} rows for one kind of place on the South Downs Way at 2 km`, async () => {
    const [lookup] = await placesLookupsDuring(() =>
      fetchFromWorker("/api/routes/south-downs-way/places?radius=2000&categories=campsite"),
    );

    expect(lookup).toMatchObject({ route: "south-downs-way", categories: "campsite", cache: "miss" });
    expect(lookup.rowsRead).toBeGreaterThan(0);
    expect(lookup.rowsRead).toBeLessThan(ONE_CATEGORY_READ_BUDGET);
  });

  it(`reads fewer than ${NEAR_A_NIGHT_READ_BUDGET} rows for one kind of place around one night's stop`, async () => {
    const [aroundNight, wholeRoute] = await placesLookupsDuring(async () => {
      // A 1 km radius, so neither lookup has been cached by the tests above.
      await fetchFromWorker("/api/routes/south-downs-way/places?radius=1000&categories=campsite&near=102");
      await fetchFromWorker("/api/routes/south-downs-way/places?radius=1000&categories=campsite");
    });

    expect(aroundNight).toMatchObject({ categories: "campsite", cache: "miss" });
    expect(aroundNight.rowsRead).toBeLessThan(NEAR_A_NIGHT_READ_BUDGET);
    expect(aroundNight.rowsRead).toBeLessThan(wholeRoute.rowsRead / 10);
  });

  it("reads nothing more when the same lookup is asked for again", async () => {
    const lookups = await placesLookupsDuring(async () => {
      await fetchFromWorker("/api/routes/south-downs-way/places?radius=1000&categories=hostel");
      await fetchFromWorker("/api/routes/south-downs-way/places?radius=1000&categories=hostel");
    });

    expect(lookups.map(({ cache, rowsRead }) => ({ cache, rowsRead }))).toEqual([
      { cache: "miss", rowsRead: expect.any(Number) },
      { cache: "hit", rowsRead: 0 },
    ]);
  });
});
