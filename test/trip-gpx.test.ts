import { exports } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";

import type { PlaceAlongRoute } from "~/lib/place-data";
import type { RouteGeometry } from "~/lib/route-data";
import { createRouteLocator, type RouteLocator } from "~/lib/route-measure";
import { tripGpx, type TripGpxForm } from "~/lib/trip-gpx";
import { defaultTripInputs, planTrip, type TripInputs } from "~/lib/trip-planner";
import { estimateWalkingSeconds } from "~/lib/walking-time";

import southDownsWayGeometry from "../fixtures/seed/routes/r2/routes/osm-relation-77976/geometry.geojson?raw";
import southDownsWayProfile from "../fixtures/seed/routes/r2/routes/osm-relation-77976/profile.json";
import seedRoutes from "../fixtures/seed/routes/routes.json";

const southDownsWay = seedRoutes.find((route) => route.slug === "south-downs-way")!;
const WINCHESTER_LON = -1.3;
const EASTBOURNE_LON = 0.27;
let places: PlaceAlongRoute[];
let locator: RouteLocator;

beforeAll(async () => {
  const response = await exports.default.fetch("https://hiking.test/api/routes/south-downs-way/places?radius=2000");
  places = (await response.json<{ places: PlaceAlongRoute[] }>()).places;
  locator = createRouteLocator(JSON.parse(southDownsWayGeometry) as RouteGeometry, southDownsWayProfile)!;
});

function gpxFor(form: TripGpxForm, changes: Partial<TripInputs> = {}): string {
  const inputs = {
    ...defaultTripInputs(
      southDownsWayProfile,
      southDownsWay.distance_m / 1000,
      estimateWalkingSeconds(southDownsWayProfile),
    ),
    ...changes,
  };
  return tripGpx({
    title: "7-day trip on the South Downs Way",
    pageUrl: "https://hiking.test/routes/south-downs-way/plan",
    plan: planTrip(southDownsWayProfile, places, inputs),
    profile: southDownsWayProfile,
    locator,
    form,
    generatedAt: new Date("2026-12-28T12:00:00Z"),
  });
}

function trackPointLongitudes(gpx: string): number[] {
  return [...gpx.matchAll(/<trkpt lat="[^"]+" lon="([^"]+)">/g)].map((match) => Number(match[1]));
}

describe("a planned trip as GPX", () => {
  it("is one track with a waypoint for each night, carrying the licence notices", () => {
    const gpx = gpxFor("one-track");

    expect(gpx.match(/<trk>/g)).toHaveLength(1);
    expect(gpx.match(/<wpt /g)).toHaveLength(6);
    expect([...gpx.matchAll(/<wpt [^>]+>\n<name>([^<]+)<\/name>/g)].map((match) => match[1].split(":")[0])).toEqual([
      "Night 1",
      "Night 2",
      "Night 3",
      "Night 4",
      "Night 5",
      "Night 6",
    ]);
    expect(gpx).toContain('<copyright author="OpenStreetMap contributors">');
    expect(gpx).toContain("Elevation produced using Copernicus WorldDEM-30");
    expect(gpx).toContain("do not incur any liability for any use of the Copernicus WorldDEM-30");
    expect(gpx).toMatch(/<trkpt lat="[^"]+" lon="[^"]+"><ele>\d+\.\d<\/ele><\/trkpt>/);
  });

  it("can have a track for each day instead", () => {
    const gpx = gpxFor("track-per-day");

    expect(gpx.match(/<trk>/g)).toHaveLength(7);
    expect(gpx).toMatch(/<trk>\n<name>Day 1: 0\.0 km to \d+\.\d km<\/name>/);
    expect(gpx.match(/<wpt /g)).toHaveLength(6);
  });

  it("runs from Winchester to Eastbourne, or the other way for a trip in reverse", () => {
    const forwards = trackPointLongitudes(gpxFor("one-track"));
    const backwards = trackPointLongitudes(gpxFor("one-track", { direction: "reverse" }));

    expect(forwards[0]).toBeCloseTo(WINCHESTER_LON, 1);
    expect(forwards.at(-1)).toBeCloseTo(EASTBOURNE_LON, 1);
    expect(backwards[0]).toBeCloseTo(EASTBOURNE_LON, 1);
    expect(backwards.at(-1)).toBeCloseTo(WINCHESTER_LON, 1);
  });

  it("escapes place names so they can't break the file", () => {
    const gpx = gpxFor("one-track");

    expect(gpx).not.toMatch(/<name>[^<]*&(?!amp;|lt;|gt;|quot;|apos;)[^<]*<\/name>/);
  });
});
