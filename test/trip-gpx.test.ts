import { exports } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";

import type { PlaceAlongRoute, PlaceCategory } from "~/lib/place-data";
import type { RouteGeometry } from "~/lib/route-data";
import { escapeXml } from "~/lib/route-gpx";
import { createRouteLocator, type RouteLocator } from "~/lib/route-measure";
import { plannedTripGpx, type TripGpxForm } from "~/lib/trip-gpx";
import { dayStatsOf, evenDays, nightKmsOf, type StarredPlace, starredByNight, starredPlaceFrom } from "~/lib/trip-plan";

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

function trackPointLongitudes(gpx: string): number[] {
  return [...gpx.matchAll(/<trkpt lat="[^"]+" lon="([^"]+)">/g)].map((match) => Number(match[1]));
}

function starredNear(km: number, name: string): StarredPlace {
  const place = places.reduce((best, candidate) =>
    Math.abs(candidate.kmAlongRoute - km) < Math.abs(best.kmAlongRoute - km) ? candidate : best,
  );
  return { ...starredPlaceFrom(place), name };
}

describe("a planned trip as GPX", () => {
  const stretch = { direction: "forward" as const, fromKm: 0, toKm: southDownsWay.distance_m / 1000 };

  function v2Gpx(form: TripGpxForm, starredPlaces: StarredPlace[] = [], direction: "forward" | "reverse" = "forward") {
    const tripStretch = { ...stretch, direction };
    const days = evenDays(tripStretch, 7);
    return plannedTripGpx({
      title: "7-day trip on the South Downs Way",
      pageUrl: "https://hiking.test/routes/south-downs-way/plan",
      days: dayStatsOf(southDownsWayProfile, { ...tripStretch, days }),
      starred: starredByNight(days, starredPlaces),
      profile: southDownsWayProfile,
      locator,
      form,
      generatedAt: new Date("2026-12-29T12:00:00Z"),
    });
  }

  it("marks each night's stop and each starred place, with the licence notices", () => {
    const nightKms = nightKmsOf(evenDays(stretch, 7));
    const gpx = v2Gpx("one-track", [starredNear(nightKms[0], "Somewhere & Co"), starredNear(nightKms[3], "Another")]);

    expect(gpx.match(/<trk>/g)).toHaveLength(1);
    expect([...gpx.matchAll(/<wpt [^>]+>\n<name>([^<]+)<\/name>/g)].map((match) => match[1])).toEqual([
      "Night 1",
      "Night 2",
      "Night 3",
      "Night 4",
      "Night 5",
      "Night 6",
      "Night 1 option: Somewhere &amp; Co",
      "Night 4 option: Another",
    ]);
    expect(gpx).toContain("Elevation produced using Copernicus WorldDEM-30");
  });

  it("can have a track for each day, and runs the other way for a trip in reverse", () => {
    expect(v2Gpx("track-per-day").match(/<trk>/g)).toHaveLength(7);
    const longitudes = trackPointLongitudes(v2Gpx("one-track", [], "reverse"));
    expect(longitudes[0]).toBeCloseTo(EASTBOURNE_LON, 1);
    expect(longitudes.at(-1)).toBeCloseTo(WINCHESTER_LON, 1);
  });

  it("strips illegal XML 1.0 control characters while preserving valid whitespace", () => {
    expect(escapeXml("Camp\u0000\u0007\u000B\u000C\u001F\uFFFE\t\n\r & <Site>")).toBe("Camp\t\n\r &amp; &lt;Site&gt;");
  });

  it("maps each place category to an appropriate GPX waypoint symbol", () => {
    const night1Km = nightKmsOf(evenDays(stretch, 7))[0];
    const base = starredNear(night1Km, "Spot");
    const cases: [PlaceCategory, string][] = [
      ["campsite", "Campground"],
      ["bothy", "Shelter"],
      ["hut", "Shelter"],
      ["shelter", "Shelter"],
      ["hostel", "Lodging"],
      ["water", "Drinking Water"],
      ["shop", "Shopping Center"],
      ["pub", "Bar"],
      ["cafe", "Restaurant"],
      ["station", "Ground Transportation"],
      ["post_office", "Post Office"],
    ];
    const starredPlaces = cases.map(([category], index) => ({
      ...base,
      id: `spot-${index}`,
      name: `Spot ${category}`,
      category,
    }));
    const gpx = v2Gpx("one-track", starredPlaces);
    for (const [category, symbol] of cases) {
      expect(gpx).toContain(`<name>Night 1 option: Spot ${category}</name>`);
      const match = gpx.match(new RegExp(`<name>Night 1 option: Spot ${category}</name>[\\s\\S]*?<sym>([^<]+)</sym>`));
      expect(match?.[1]).toBe(symbol);
    }
  });
});
