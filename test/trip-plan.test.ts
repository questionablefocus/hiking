import { describe, expect, it } from "vitest";

import {
  dayStatsOf,
  evenDays,
  longestDayKm,
  mostWalkingDaysFor,
  nightKmsOf,
  restNightsOf,
  type StarredPlace,
  starredByNight,
  type TripDay,
  type TripInputs,
  type WalkingDayStats,
  walkingDaysAt,
  walkingDaysOf,
  withDayDistance,
  withDayEnd,
  withRestToggled,
  withWalkingDayCount,
} from "~/lib/trip-plan";
import { secondsAt, type TripStretch, tripTrack } from "~/lib/trip-track";

import southDownsWayProfile from "../fixtures/seed/routes/r2/routes/osm-relation-77976/profile.json";
import seedRoutes from "../fixtures/seed/routes/routes.json";

const southDownsWay = seedRoutes.find((route) => route.slug === "south-downs-way")!;
const LENGTH_KM = southDownsWay.distance_m / 1000;
const WHOLE_ROUTE: TripStretch = { direction: "forward", fromKm: 0, toKm: LENGTH_KM };
const REVERSE: TripStretch = { ...WHOLE_ROUTE, direction: "reverse" };

function walkingDistancesKm(stretch: TripStretch, days: TripDay[]): number[] {
  return dayStatsOf(southDownsWayProfile, { ...stretch, days }).flatMap((day) =>
    day.kind === "walk" ? [Math.abs(day.toKm - day.fromKm)] : [],
  );
}

function starred(id: string, kmAlongRoute: number): StarredPlace {
  return {
    id,
    name: id,
    unnamedLabel: null,
    category: "campsite",
    lat: 50.9,
    lon: -0.5,
    kmAlongRoute,
    distanceOffRouteM: 300,
    website: null,
    phone: null,
    osmUrl: `https://www.openstreetmap.org/node/${id.length}`,
  };
}

describe("days and distance a day", () => {
  it("splits the South Downs Way into 7 days of equal distance", () => {
    const days = evenDays(WHOLE_ROUTE, 7);

    expect(days).toHaveLength(7);
    for (const distanceKm of walkingDistancesKm(WHOLE_ROUTE, days)) expect(distanceKm).toBeCloseTo(23.37, 1);
    expect(days.at(-1)!.endKm).toBe(LENGTH_KM);
  });

  it("works out the days from a distance a day, never making a day longer than it", () => {
    expect(walkingDaysAt(WHOLE_ROUTE, 25)).toBe(7);
    expect(walkingDaysAt(WHOLE_ROUTE, 20)).toBe(9);
    expect(walkingDaysAt(WHOLE_ROUTE, 200)).toBe(1);
    expect(walkingDaysAt(WHOLE_ROUTE, 163.6)).toBe(1);
  });

  it("walks the other way, from Eastbourne to Winchester", () => {
    const days = evenDays(REVERSE, 7);
    const stats = dayStatsOf(southDownsWayProfile, { ...REVERSE, days });

    expect(stats[0]).toMatchObject({ kind: "walk", fromKm: LENGTH_KM });
    expect(days.at(-1)!.endKm).toBe(0);
    expect(stats.every((day) => day.kind === "walk" && day.fromKm > day.toKm)).toBe(true);
  });

  it("moves one day's end and re-splits only the days after it, keeping the number of days", () => {
    const days = evenDays(WHOLE_ROUTE, 7);

    const moved = withDayEnd(WHOLE_ROUTE, days, 2, 55);
    const distances = walkingDistancesKm(WHOLE_ROUTE, moved);

    expect(moved).toHaveLength(7);
    expect(moved[0]).toEqual(days[0]);
    expect(moved[1].endKm).toBe(55);
    // Day ends fall on the profile's 25 m samples, so distances are checked to the nearest 0.1 km.
    for (const distanceKm of distances.slice(2)) expect(distanceKm).toBeCloseTo((LENGTH_KM - 55) / 5, 1);
  });

  it("sets one day's distance", () => {
    const shorter = withDayDistance(WHOLE_ROUTE, evenDays(WHOLE_ROUTE, 7), 3, 15);

    expect(walkingDistancesKm(WHOLE_ROUTE, shorter)[2]).toBeCloseTo(15, 1);
  });

  it("never lets a moved end swallow the day before or the days after", () => {
    const days = evenDays(WHOLE_ROUTE, 7);

    expect(withDayEnd(WHOLE_ROUTE, days, 3, 0)[2].endKm).toBeCloseTo(days[1].endKm + 0.5, 5);
    expect(withDayEnd(WHOLE_ROUTE, days, 3, 500)[2].endKm).toBeCloseTo(LENGTH_KM - 0.5 * 4, 5);
    expect(withDayEnd(WHOLE_ROUTE, days, 7, 100)).toBe(days);
  });
});

describe("rest days", () => {
  it("adds a rest day after a night, spent where that night was, without adding distance", () => {
    const days = withRestToggled(evenDays(WHOLE_ROUTE, 7), 3);
    const stats = dayStatsOf(southDownsWayProfile, { ...WHOLE_ROUTE, days });

    expect(days).toHaveLength(8);
    expect(stats[3]).toEqual({ kind: "rest", dayNumber: 4, afterNight: 3, atKm: days[2].endKm });
    expect(restNightsOf(days)).toEqual([3]);
    expect(walkingDaysOf(days)).toHaveLength(7);
  });

  it("keeps a rest day when the plan is re-split, as long as its night still exists", () => {
    const days = withRestToggled(evenDays(WHOLE_ROUTE, 7), 3);

    expect(restNightsOf(withWalkingDayCount(WHOLE_ROUTE, days, 9))).toEqual([3]);
    expect(restNightsOf(withDayEnd(WHOLE_ROUTE, days, 2, 40))).toEqual([3]);
    expect(restNightsOf(withWalkingDayCount(WHOLE_ROUTE, days, 3))).toEqual([]);
  });

  it("takes a rest day away again", () => {
    const days = withRestToggled(withRestToggled(evenDays(WHOLE_ROUTE, 7), 3), 3);

    expect(days).toEqual(evenDays(WHOLE_ROUTE, 7));
  });
});

describe("day stats", () => {
  it("gives each day its distance, climb and walking time, adding up to the whole route", () => {
    const inputs: TripInputs = { ...WHOLE_ROUTE, days: evenDays(WHOLE_ROUTE, 7) };
    const stats = dayStatsOf(southDownsWayProfile, inputs).filter((day) => day.kind === "walk");

    const totalM = stats.reduce((total, day) => total + day.distanceM, 0);
    const ascentM = stats.reduce((total, day) => total + day.ascentM, 0);
    expect(totalM / 1000).toBeCloseTo(163.6, 0);
    expect(Math.abs(ascentM - southDownsWay.ascent_m) / southDownsWay.ascent_m).toBeLessThan(0.03);
    expect(stats.at(-1)!.isLastDay).toBe(true);
    expect(stats.slice(0, -1).every((day) => !day.isLastDay)).toBe(true);
    for (const day of stats) expect(day.walkingSeconds / 3600).toBeGreaterThan(4);
  });
});

describe("starred places", () => {
  it("shows each starred place under the night whose stop it's near", () => {
    const days = evenDays(WHOLE_ROUTE, 7);
    const [firstNightKm, secondNightKm] = nightKmsOf(days);

    const { byNight, other } = starredByNight(days, [
      starred("near-night-2", secondNightKm + 1.5),
      starred("near-night-1", firstNightKm - 2),
    ]);

    expect(byNight.get(1)?.map((place) => place.id)).toEqual(["near-night-1"]);
    expect(byNight.get(2)?.map((place) => place.id)).toEqual(["near-night-2"]);
    expect(other).toEqual([]);
  });

  it("keeps starred places that no night is near any more, rather than losing them", () => {
    const sevenDays = evenDays(WHOLE_ROUTE, 7);
    const place = starred("near-night-1", nightKmsOf(sevenDays)[0]);

    const { byNight, other } = starredByNight(withWalkingDayCount(WHOLE_ROUTE, sevenDays, 5), [place]);

    expect([...byNight.values()].flat()).toEqual([]);
    expect(other).toEqual([place]);
  });
});

describe("short stretches and edge cases", () => {
  it("caps walking days to what fits with no day shorter than 0.5 km, and guards withDayEnd", () => {
    const shortStretch: TripStretch = { direction: "forward", fromKm: 10, toKm: 11.2 };
    expect(mostWalkingDaysFor(shortStretch)).toBe(2);
    expect(evenDays(shortStretch, 10)).toHaveLength(2);

    const tinyStretch: TripStretch = { direction: "forward", fromKm: 10, toKm: 10.3 };
    expect(mostWalkingDaysFor(tinyStretch)).toBe(1);
    expect(evenDays(tinyStretch, 5)).toHaveLength(1);

    // Stale days with too many stops for the stretch never invert day ends or yield negative longestDayKm.
    const overcrowded: TripDay[] = [{ endKm: 10.4 }, { endKm: 10.8 }, { endKm: 11.2 }];
    expect(longestDayKm(shortStretch, overcrowded, 2)).toBeGreaterThanOrEqual(0);
    const guarded = withDayEnd(shortStretch, overcrowded, 2, 10.6);
    expect(guarded[1].endKm).toBeGreaterThanOrEqual(guarded[0].endKm);
  });

  it("anchors tripTrack endpoints between profile samples and clamps secondsAt", () => {
    // 10 m stretch strictly between two 25 m samples: no profile sample falls inside [fromM, toM].
    const sample0 = southDownsWayProfile.distances_m[10];
    const sample1 = southDownsWayProfile.distances_m[11];
    const fromKm = (sample0 + (sample1 - sample0) * 0.2) / 1000;
    const toKm = (sample0 + (sample1 - sample0) * 0.8) / 1000;
    const stretch: TripStretch = { direction: "forward", fromKm, toKm };

    const track = tripTrack(southDownsWayProfile, stretch);
    expect(track.alongM[0]).toBe(0);
    expect(track.lengthM).toBeCloseTo((toKm - fromKm) * 1000, 3);
    expect(secondsAt(track, -100)).toBe(0);
    expect(secondsAt(track, track.lengthM + 100)).toBe(track.seconds.at(-1));

    const stats = dayStatsOf(southDownsWayProfile, { ...stretch, days: evenDays(stretch, 1) });
    expect(stats[0].kind).toBe("walk");
    const walk = stats[0] as WalkingDayStats;
    expect(walk.walkingSeconds).toBeGreaterThanOrEqual(0);
    expect(Number.isNaN(walk.walkingSeconds)).toBe(false);

    const emptyProfileTrack = tripTrack({ distances_m: [], elevations_m: [], piece_starts: [] }, stretch);
    expect(emptyProfileTrack.alongM[0]).toBe(0);
    expect(Number.isNaN(secondsAt(emptyProfileTrack, 50))).toBe(false);
    expect(secondsAt({ ...emptyProfileTrack, alongM: [], elevations: [], seconds: [], lengthM: 0 }, 50)).toBe(0);
  });
});
