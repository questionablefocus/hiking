import { exports } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";

import type { PlaceAlongRoute } from "~/lib/place-data";
import {
  defaultTripInputs,
  planTrip,
  type RestDay,
  type TripInputs,
  type TripPlan,
  type WalkingDay,
} from "~/lib/trip-planner";
import { estimateWalkingSeconds } from "~/lib/walking-time";

import southDownsWayProfile from "../fixtures/seed/routes/r2/routes/osm-relation-77976/profile.json";
import seedRoutes from "../fixtures/seed/routes/routes.json";

const southDownsWay = seedRoutes.find((route) => route.slug === "south-downs-way")!;
const INDOOR = new Set(["bothy", "hut", "hostel", "guesthouse", "hotel"]);
let places: PlaceAlongRoute[];

beforeAll(async () => {
  const response = await exports.default.fetch("https://hiking.test/api/routes/south-downs-way/places?radius=2000");
  places = (await response.json<{ places: PlaceAlongRoute[] }>()).places;
});

function southDownsWayInputs(changes: Partial<TripInputs> = {}): TripInputs {
  return {
    ...defaultTripInputs(
      southDownsWayProfile,
      southDownsWay.distance_m / 1000,
      estimateWalkingSeconds(southDownsWayProfile),
    ),
    ...changes,
  };
}

function walkingDays(plan: TripPlan): WalkingDay[] {
  return plan.days.filter((day): day is WalkingDay => day.kind === "walk");
}

function totalDistanceM(plan: TripPlan): number {
  return walkingDays(plan).reduce((total, day) => total + day.distanceM, 0);
}

function overnightCategoriesPreferring(preference: "campsites" | "indoor"): string[] {
  const plan = planTrip(
    southDownsWayProfile,
    places,
    southDownsWayInputs({ rules: { preference, indoorEveryNthNight: null, maxOffRouteM: 2000 } }),
  );
  return walkingDays(plan).flatMap((day) => (day.overnight ? [day.overnight.place.category] : []));
}

function campsitesAmong(categories: string[]): number {
  return categories.filter((category) => category === "campsite").length;
}

describe("planning a trip", () => {
  it("walks the South Downs Way in its recommended 7 days, ending every night at a real place to stay", () => {
    const plan = planTrip(southDownsWayProfile, places, southDownsWayInputs());
    const days = walkingDays(plan);

    expect(days).toHaveLength(7);
    expect(days[0].fromKm).toBe(0);
    expect(days.at(-1)!.toKm).toBeCloseTo(163.6, 0);
    expect(days.at(-1)!.isLastDay).toBe(true);
    for (const day of days.slice(0, -1)) {
      expect(day.noAccommodationNearby).toBe(false);
      expect(places.map((place) => place.id)).toContain(day.overnight!.place.id);
      expect(day.overnight!.distanceOffRouteM).toBeLessThanOrEqual(2000);
      expect(day.overnight!.km).toBeCloseTo(day.toKm, 1);
    }
    expect(totalDistanceM(plan)).toBeCloseTo(plan.distanceM, -1);
  });

  it("gives each day its distance, climb and walking time, adding up to the whole trip", () => {
    const plan = planTrip(southDownsWayProfile, places, southDownsWayInputs());
    const days = walkingDays(plan);

    for (const day of days) {
      expect(day.distanceM).toBeGreaterThan(10_000);
      expect(day.ascentM).toBeGreaterThan(100);
      expect(day.walkingSeconds / 3600).toBeGreaterThan(2);
      expect(day.walkingSeconds / 3600).toBeLessThan(9);
    }
    const ascentM = days.reduce((total, day) => total + day.ascentM, 0);
    expect(Math.abs(ascentM - southDownsWay.ascent_m) / southDownsWay.ascent_m).toBeLessThan(0.03);
    const walkingSeconds = days.reduce((total, day) => total + day.walkingSeconds, 0);
    expect(walkingSeconds).toBeCloseTo(plan.walkingSeconds, -2);
  });

  it("walks the other way, from Eastbourne to Winchester", () => {
    const forwards = planTrip(southDownsWayProfile, places, southDownsWayInputs());
    const reverse = planTrip(southDownsWayProfile, places, southDownsWayInputs({ direction: "reverse" }));
    const days = walkingDays(reverse);

    expect(days[0].fromKm).toBeCloseTo(163.6, 0);
    expect(days.at(-1)!.toKm).toBeCloseTo(0, 1);
    expect(days.every((day) => day.fromKm > day.toKm)).toBe(true);
    expect(days.length).toBeGreaterThanOrEqual(6);
    expect(days.length).toBeLessThanOrEqual(8);
    // Climb swaps: what goes up one way comes down the other.
    const reverseAscentM = days.reduce((total, day) => total + day.ascentM, 0);
    const forwardDescentM = walkingDays(forwards).reduce((total, day) => total + day.descentM, 0);
    expect(Math.abs(reverseAscentM - forwardDescentM) / forwardDescentM).toBeLessThan(0.03);
  });

  it("plans by distance a day, ending each day near the target", () => {
    const plan = planTrip(southDownsWayProfile, places, southDownsWayInputs({ pace: { kind: "distance", km: 25 } }));
    const days = walkingDays(plan).slice(0, -1);

    for (const day of days) {
      expect(day.distanceM).toBeGreaterThanOrEqual(15_000);
      expect(day.distanceM).toBeLessThanOrEqual(35_000);
    }
    const averageM = days.reduce((total, day) => total + day.distanceM, 0) / days.length;
    expect(averageM).toBeGreaterThan(22_000);
    expect(averageM).toBeLessThan(28_000);
  });

  it("plans by walking time a day", () => {
    const plan = planTrip(southDownsWayProfile, places, southDownsWayInputs({ pace: { kind: "time", hours: 4 } }));
    const days = walkingDays(plan);

    expect(days.length).toBeGreaterThanOrEqual(8);
    for (const day of days.slice(0, -1)) {
      expect(day.walkingSeconds / 3600).toBeGreaterThan(3);
      expect(day.walkingSeconds / 3600).toBeLessThan(5);
    }
  });

  it("lets one day have its own target, and moves the days after it", () => {
    const baseline = walkingDays(planTrip(southDownsWayProfile, places, southDownsWayInputs()));
    const withShortDay = walkingDays(
      planTrip(southDownsWayProfile, places, southDownsWayInputs({ dayTargets: { 2: { kind: "distance", km: 10 } } })),
    );

    expect(withShortDay[0]).toEqual(baseline[0]);
    expect(withShortDay[1].distanceM).toBeLessThan(14_000);
    expect(withShortDay[2].fromKm).toBeLessThan(baseline[2].fromKm - 5);
  });

  it("adds a rest day after a night without adding any distance", () => {
    const baseline = planTrip(southDownsWayProfile, places, southDownsWayInputs());
    const withRest = planTrip(southDownsWayProfile, places, southDownsWayInputs({ restAfterNights: [3] }));
    const restDay = withRest.days[3] as RestDay;

    expect(withRest.days).toHaveLength(baseline.days.length + 1);
    expect(restDay.kind).toBe("rest");
    expect(restDay.dayNumber).toBe(4);
    expect(restDay.afterNight).toBe(3);
    expect(restDay.overnight).toEqual((withRest.days[2] as WalkingDay).overnight);
    expect(totalDistanceM(withRest)).toBe(totalDistanceM(baseline));
    expect(walkingDays(withRest).map((day) => day.toKm)).toEqual(walkingDays(baseline).map((day) => day.toKm));
  });

  it("spends every third night indoors", () => {
    const plan = planTrip(
      southDownsWayProfile,
      places,
      southDownsWayInputs({ rules: { preference: "campsites", indoorEveryNthNight: 3, maxOffRouteM: 2000 } }),
    );
    const days = walkingDays(plan);

    expect(INDOOR.has(days[2].overnight!.place.category)).toBe(true);
    expect(INDOOR.has(days[5].overnight!.place.category)).toBe(true);
    expect(days.every((day) => !day.indoorNightNotMet)).toBe(true);
  });

  it("prefers campsites or indoor places when asked", () => {
    const preferringCampsites = overnightCategoriesPreferring("campsites");
    const preferringIndoor = overnightCategoriesPreferring("indoor");

    expect(campsitesAmong(preferringCampsites)).toBeGreaterThanOrEqual(5);
    expect(preferringIndoor.length - campsitesAmong(preferringIndoor)).toBeGreaterThan(
      preferringCampsites.length - campsitesAmong(preferringCampsites),
    );
  });

  it("ends a day at the place someone chose, and re-plans the days after it", () => {
    const baseline = walkingDays(planTrip(southDownsWayProfile, places, southDownsWayInputs()));
    const day = baseline.find((candidate) =>
      candidate.alternatives.some((place) => place.km !== candidate.overnight?.km),
    )!;
    const alternative = day.alternatives.find((place) => place.km !== day.overnight!.km)!;
    const index = day.walkingDayNumber - 1;

    const adjusted = walkingDays(
      planTrip(
        southDownsWayProfile,
        places,
        southDownsWayInputs({ dayEnds: { [day.walkingDayNumber]: { kind: "place", placeId: alternative.place.id } } }),
      ),
    );

    expect(adjusted.slice(0, index)).toEqual(baseline.slice(0, index));
    expect(adjusted[index].overnight!.place.id).toBe(alternative.place.id);
    expect(adjusted[index + 1].fromKm).toBeCloseTo(alternative.km, 1);
    expect(adjusted[index].alternatives.map((stop) => stop.place.id)).toContain(day.overnight!.place.id);
  });

  it("ends a day near a point someone dragged it to", () => {
    const adjusted = walkingDays(
      planTrip(southDownsWayProfile, places, southDownsWayInputs({ dayEnds: { 1: { kind: "km", km: 15 } } })),
    );

    expect(Math.abs(adjusted[0].toKm - 15)).toBeLessThan(3);
    expect(adjusted[1].fromKm).toBe(adjusted[0].toKm);
  });

  it("ends a day at its target, and says so, when there's nowhere to stay nearby", () => {
    const plan = planTrip(southDownsWayProfile, [], southDownsWayInputs({ pace: { kind: "distance", km: 30 } }));
    const days = walkingDays(plan);

    expect(days[0].toKm).toBeCloseTo(30, 1);
    expect(days[0].overnight).toBeNull();
    expect(days[0].noAccommodationNearby).toBe(true);
    expect(days.at(-1)!.noAccommodationNearby).toBe(false);
  });

  it("only plans the stretch chosen", () => {
    const plan = planTrip(
      southDownsWayProfile,
      places,
      southDownsWayInputs({ fromKm: 50, toKm: 100, pace: { kind: "days", days: 2 } }),
    );
    const days = walkingDays(plan);

    expect(days[0].fromKm).toBeCloseTo(50, 1);
    expect(days.at(-1)!.toKm).toBeCloseTo(100, 1);
    expect(days.length).toBeGreaterThanOrEqual(2);
    expect(days.length).toBeLessThanOrEqual(3);
  });

  it("lists water, resupply and food on the way each day", () => {
    const days = walkingDays(planTrip(southDownsWayProfile, places, southDownsWayInputs()));
    const allStops = days.flatMap((day) => [...day.stops.water, ...day.stops.resupply, ...day.stops.food]);

    expect(allStops.length).toBeGreaterThan(10);
    for (const day of days) {
      for (const stop of [...day.stops.water, ...day.stops.food]) {
        expect(stop.km).toBeGreaterThanOrEqual(day.fromKm - 0.1);
        expect(stop.km).toBeLessThanOrEqual(day.toKm + 0.1);
      }
    }
  });
});
