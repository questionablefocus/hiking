import { describe, expect, it } from "vitest";

import {
  climbAlong,
  DAILY_WALKING_HOURS,
  type ElevationProfile,
  estimateWalkingSeconds,
  isMultiDay,
  recommendedDays,
} from "~/lib/walking-time";

import southDownsWayProfile from "../fixtures/seed/routes/r2/routes/osm-relation-77976/profile.json";
import seedRoutes from "../fixtures/seed/routes/routes.json";

const SECONDS_PER_HOUR = 3600;
const southDownsWay = seedRoutes.find((route) => route.slug === "south-downs-way")!;

/** A profile sampled every 25 m, with heights given by `heightAt(distanceM)`. */
function profileOver(lengthM: number, heightAt: (distanceM: number) => number): ElevationProfile {
  const distances = Array.from({ length: lengthM / 25 + 1 }, (_, index) => index * 25);
  return { distances_m: distances, elevations_m: distances.map(heightAt), piece_starts: [] };
}

describe("walking time", () => {
  it("estimates about 36 hours of walking for the South Downs Way", () => {
    const hours = estimateWalkingSeconds(southDownsWayProfile) / SECONDS_PER_HOUR;

    expect(hours).toBeGreaterThan(34);
    expect(hours).toBeLessThan(37);
  });

  it("walks 5 km of flat ground in about an hour", () => {
    const flat = profileOver(5000, () => 100);

    expect(estimateWalkingSeconds(flat) / SECONDS_PER_HOUR).toBeCloseTo(0.99, 2);
  });

  it("takes longer uphill than on the flat, and longer down a steep slope than a gentle one", () => {
    const flat = estimateWalkingSeconds(profileOver(2000, () => 100));
    const uphill = estimateWalkingSeconds(profileOver(2000, (distanceM) => distanceM * 0.1));
    const gentleDescent = estimateWalkingSeconds(profileOver(2000, (distanceM) => 1000 - distanceM * 0.05));
    const steepDescent = estimateWalkingSeconds(profileOver(2000, (distanceM) => 1000 - distanceM * 0.3));

    expect(uphill).toBeGreaterThan(flat * 1.3);
    expect(gentleDescent).toBeLessThan(flat);
    expect(steepDescent).toBeGreaterThan(gentleDescent * 1.5);
  });

  it("adds no time for a ferry or a gap between pieces of the route", () => {
    const withFerry: ElevationProfile = {
      distances_m: [0, 25, 50, 50, 75, 100],
      elevations_m: [10, 10, 10, 10, 10, 10],
      piece_starts: [3],
    };

    expect(estimateWalkingSeconds(withFerry)).toBeCloseTo(estimateWalkingSeconds(profileOver(100, () => 10)));
  });

  it("can be worked out for one stretch of the route, and the stretches add up to the whole", () => {
    const middle = Math.floor(southDownsWayProfile.distances_m.length / 2);
    const firstHalf = estimateWalkingSeconds(southDownsWayProfile, { endIndex: middle });
    const secondHalf = estimateWalkingSeconds(southDownsWayProfile, { startIndex: middle });

    expect(firstHalf + secondHalf).toBeCloseTo(estimateWalkingSeconds(southDownsWayProfile), 6);
  });
});

describe("recommended days", () => {
  it(`recommends the South Downs Way as 7 days, which calibrates the daily budget (${DAILY_WALKING_HOURS} h of walking)`, () => {
    const southDownsWaySeconds = estimateWalkingSeconds(southDownsWayProfile);

    expect(recommendedDays(southDownsWaySeconds)).toBe(7);
    expect(isMultiDay(southDownsWaySeconds)).toBe(true);
  });

  it("treats a walk within one day's budget as a day route", () => {
    const fourHours = 4 * SECONDS_PER_HOUR;

    expect(recommendedDays(fourHours)).toBe(1);
    expect(isMultiDay(fourHours)).toBe(false);
  });

  it("adds a day as soon as the walking goes over a whole number of days' budget", () => {
    const budget = DAILY_WALKING_HOURS * SECONDS_PER_HOUR;

    expect(recommendedDays(2 * budget)).toBe(2);
    expect(recommendedDays(2 * budget + 60)).toBe(3);
  });
});

describe("climb", () => {
  it("matches the South Downs Way's published ascent and descent to within 1%", () => {
    const { ascentM, descentM } = climbAlong(southDownsWayProfile);

    expect(Math.abs(ascentM - southDownsWay.ascent_m) / southDownsWay.ascent_m).toBeLessThan(0.01);
    expect(Math.abs(descentM - southDownsWay.descent_m) / southDownsWay.descent_m).toBeLessThan(0.01);
  });

  it("ignores wobbles of less than 3 m", () => {
    const bumpy = profileOver(1000, (distanceM) => 100 + (distanceM % 50 === 0 ? 0 : 2.5));

    expect(climbAlong(bumpy)).toEqual({ ascentM: 0, descentM: 0 });
  });

  it("counts a steady climb in full once it has risen 3 m", () => {
    const hill = profileOver(1000, (distanceM) => (distanceM <= 500 ? distanceM * 0.1 : 50 - (distanceM - 500) * 0.1));

    expect(climbAlong(hill)).toEqual({ ascentM: 50, descentM: 50 });
  });

  it("doesn't count the height difference across a ferry as climb", () => {
    const acrossAnEstuary: ElevationProfile = {
      distances_m: [0, 25, 50, 50, 75],
      elevations_m: [5, 5, 5, 40, 40],
      piece_starts: [3],
    };

    expect(climbAlong(acrossAnEstuary)).toEqual({ ascentM: 0, descentM: 0 });
  });

  it("gives stage totals that add up to roughly the route total", () => {
    const stageEnds = [0, 1500, 3000, 4500, southDownsWayProfile.distances_m.length - 1];
    let stagesAscentM = 0;
    for (let stage = 0; stage < stageEnds.length - 1; stage++) {
      stagesAscentM += climbAlong(southDownsWayProfile, {
        startIndex: stageEnds[stage],
        endIndex: stageEnds[stage + 1],
      }).ascentM;
    }

    expect(Math.abs(stagesAscentM - southDownsWay.ascent_m) / southDownsWay.ascent_m).toBeLessThan(0.02);
  });
});
