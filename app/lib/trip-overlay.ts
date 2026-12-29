import type { Position } from "./route-data";
import type { RouteLocator } from "./route-measure";
import type { DayStats } from "./trip-plan";
import type { TripPlan, WalkingDay } from "./trip-planner";

/** Alternate day by day, so where one day ends and the next begins shows on the map. */
export const TRIP_DAY_COLOURS = ["#c2410c", "#1d4ed8"] as const;

/** A planned trip as the map draws it: each walking day's stretch of line, and where each night is spent. */
export interface TripOverlay {
  days: { walkingDayNumber: number; colour: string; lines: Position[][] }[];
  overnights: { night: number; position: Position }[];
}

export function tripOverlayOf(plan: TripPlan, locator: RouteLocator): TripOverlay {
  const walkingDays = plan.days.filter((day): day is WalkingDay => day.kind === "walk");
  return {
    days: walkingDays.map((day, index) => ({
      walkingDayNumber: day.walkingDayNumber,
      colour: TRIP_DAY_COLOURS[index % TRIP_DAY_COLOURS.length],
      lines: locator.lineBetween(day.fromKm * 1000, day.toKm * 1000),
    })),
    overnights: walkingDays.flatMap((day) =>
      day.overnight
        ? [{ night: day.walkingDayNumber, position: [day.overnight.place.lon, day.overnight.place.lat] as Position }]
        : [],
    ),
  };
}

/** A v2 plan (PLAN A4.2) for the map: each walking day's stretch, and each night's stop on the route. */
export function tripOverlayOfDays(days: DayStats[], locator: RouteLocator): TripOverlay {
  const walkingDays = days.filter((day) => day.kind === "walk");
  return {
    days: walkingDays.map((day, index) => ({
      walkingDayNumber: day.walkingDayNumber,
      colour: TRIP_DAY_COLOURS[index % TRIP_DAY_COLOURS.length],
      lines: locator.lineBetween(day.fromKm * 1000, day.toKm * 1000),
    })),
    overnights: walkingDays
      .filter((day) => !day.isLastDay)
      .map((day) => ({ night: day.walkingDayNumber, position: locator.positionAt(day.toKm * 1000) })),
  };
}
