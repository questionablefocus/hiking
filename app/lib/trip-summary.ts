import type { DistanceUnits } from "./distance-unit-definitions";
import { formatDistance, formatWalkingTime } from "./format";
import { type DayOutline, hasEffort } from "./trip-plan";

/** Shown where a figure from the profile will go once it has loaded, so the line keeps its shape. */
export const NOT_LOADED_YET = "…";

export interface TripTotals {
  dayCount: number;
  restDays: number;
  distanceM: number;
  /** Null until every walking day's effort is known (DayOutline without the profile). */
  walkingSeconds: number | null;
}

export function tripTotalsOf(days: DayOutline[]): TripTotals {
  const walkingDays = days.filter((day) => day.kind === "walk");
  return {
    dayCount: days.length,
    restDays: days.length - walkingDays.length,
    distanceM: walkingDays.reduce((total, day) => total + day.distanceM, 0),
    walkingSeconds: walkingDays.every(hasEffort)
      ? walkingDays.reduce((total, day) => total + day.walkingSeconds, 0)
      : null,
  };
}

/** "8 days · including 1 rest day · 163.6 km · about 36 h walking" */
export function formatTripSummary(days: DayOutline[], units: DistanceUnits): string {
  const { dayCount, restDays, distanceM, walkingSeconds } = tripTotalsOf(days);
  return [
    `${dayCount} ${dayCount === 1 ? "day" : "days"}`,
    restDays > 0 ? `including ${restDays} rest ${restDays === 1 ? "day" : "days"}` : null,
    formatDistance(distanceM, units),
    `about ${walkingSeconds === null ? NOT_LOADED_YET : formatWalkingTime(walkingSeconds)} walking`,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** "8-day trip on the South Downs Way" */
export function tripTitle(days: DayOutline[], routeName: string): string {
  return tripTitleOf(days.length, routeName);
}

/** "8-day trip on the South Downs Way", from the number of days (walking and rest). */
export function tripTitleOf(dayCount: number, routeName: string): string {
  return `${dayCount}-day trip on the ${routeName}`;
}

/** Each walking day as distances along the route, for the profile's day bands. */
export function profileBandsOf(days: DayOutline[]): { fromM: number; toM: number }[] {
  return days.flatMap((day) => (day.kind === "walk" ? [{ fromM: day.fromKm * 1000, toM: day.toKm * 1000 }] : []));
}
