import { describe, expect, it } from "vitest";

import type { PlaceCategory } from "~/lib/place-data";
import type { RouteGeometry } from "~/lib/route-data";
import { escapeXml } from "~/lib/route-gpx";
import { createRouteLocator } from "~/lib/route-measure";
import { plannedTripGpx, type TripGpxForm } from "~/lib/trip-gpx";
import { dayStatsOf, evenDays, nightKmsOf, type StarredPlace, starredByNight } from "~/lib/trip-plan";

import southDownsWayGeometry from "../fixtures/seed/routes/r2/routes/osm-relation-77976/geometry.geojson?raw";
import southDownsWayProfile from "../fixtures/seed/routes/r2/routes/osm-relation-77976/profile.json";
import seedRoutes from "../fixtures/seed/routes/routes.json";
import { parseGpx } from "./support/gpx";

const southDownsWay = seedRoutes.find((route) => route.slug === "south-downs-way")!;
const locator = createRouteLocator(JSON.parse(southDownsWayGeometry) as RouteGeometry, southDownsWayProfile)!;
const WINCHESTER_LON = -1.3;
const EASTBOURNE_LON = 0.27;

/** A deterministic starred place at `km` along the South Downs Way, with zero Worker calls. */
function fixtureStarredPlace(kmAlongRoute: number, name: string, overrides: Partial<StarredPlace> = {}): StarredPlace {
  const [lon, lat] = locator.positionAt(kmAlongRoute * 1000);
  return {
    id: `osm:node:${Math.round(kmAlongRoute * 1000)}`,
    category: "campsite",
    name,
    unnamedLabel: null,
    lat,
    lon,
    distanceOffRouteM: 250,
    kmAlongRoute,
    website: "https://example.com/stay",
    phone: null,
    osmUrl: `https://www.openstreetmap.org/node/${Math.round(kmAlongRoute * 1000)}`,
    ...overrides,
  };
}

describe("a planned trip as GPX", () => {
  const stretch = { direction: "forward" as const, fromKm: 0, toKm: southDownsWay.distance_m / 1000 };

  function buildGpx(
    form: TripGpxForm,
    starredPlaces: StarredPlace[] = [],
    direction: "forward" | "reverse" = "forward",
  ) {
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

  it("produces well-formed GPX 1.1 with each night's stop, each starred place, and the licence notices", () => {
    const nightKms = nightKmsOf(evenDays(stretch, 7));
    const xml = buildGpx("one-track", [
      fixtureStarredPlace(nightKms[0], "Somewhere & Co"),
      fixtureStarredPlace(nightKms[3], "Another"),
    ]);
    const gpx = parseGpx(xml);

    expect(gpx.version).toBe("1.1");
    expect(gpx.xmlns).toBe("http://www.topografix.com/GPX/1/1");
    expect(gpx.tracks).toHaveLength(1);
    expect(gpx.waypoints.map((wpt) => wpt.name)).toEqual([
      "Night 1",
      "Night 2",
      "Night 3",
      "Night 4",
      "Night 5",
      "Night 6",
      "Night 1 option: Somewhere & Co",
      "Night 4 option: Another",
    ]);
    expect(gpx.metadata.desc).toContain("Elevation produced using Copernicus WorldDEM-30");
    expect(gpx.metadata.copyrightAuthor).toBe("OpenStreetMap contributors");
    expect(gpx.metadata.license).toBe("https://opendatacommons.org/licenses/odbl/1-0/");
  });

  it("can have a track for each day, and runs the other way for a trip in reverse", () => {
    const perDay = parseGpx(buildGpx("track-per-day"));
    expect(perDay.tracks).toHaveLength(7);

    const reverse = parseGpx(buildGpx("one-track", [], "reverse"));
    const longitudes = reverse.tracks.flatMap((trk) => trk.segments.flatMap((seg) => seg.map((pt) => pt.lon)));
    expect(longitudes[0]).toBeCloseTo(EASTBOURNE_LON, 1);
    expect(longitudes.at(-1)).toBeCloseTo(WINCHESTER_LON, 1);
  });

  it("falls back to the OpenStreetMap link when a starred place's website isn't an HTTP(S) URL", () => {
    const night1Km = nightKmsOf(evenDays(stretch, 7))[0];
    const suspicious = fixtureStarredPlace(night1Km, "Sketchy Stay", {
      website: "javascript:alert(1)",
      osmUrl: "https://www.openstreetmap.org/node/424242",
    });

    const gpx = parseGpx(buildGpx("one-track", [suspicious]));
    const starredWpt = gpx.waypoints.find((wpt) => wpt.name === "Night 1 option: Sketchy Stay");

    expect(starredWpt?.linkHref).toBe("https://www.openstreetmap.org/node/424242");
  });

  it("strips illegal XML 1.0 control characters while preserving valid whitespace", () => {
    expect(escapeXml("Camp\u0000\u0007\u000B\u000C\u001F\uFFFE\t\n\r & <Site>")).toBe("Camp\t\n\r &amp; &lt;Site&gt;");
  });

  it("maps each place category to an appropriate GPX waypoint symbol", () => {
    const night1Km = nightKmsOf(evenDays(stretch, 7))[0];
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
    const starredPlaces = cases.map(([category], index) =>
      fixtureStarredPlace(night1Km, `Spot ${category}`, { id: `osm:node:${7000 + index}`, category }),
    );

    const gpx = parseGpx(buildGpx("one-track", starredPlaces));
    for (const [category, symbol] of cases) {
      const waypoint = gpx.waypoints.find((wpt) => wpt.name === `Night 1 option: Spot ${category}`);
      expect(waypoint?.sym).toBe(symbol);
    }
  });
});
