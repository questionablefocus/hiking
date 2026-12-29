import type { DistanceUnits } from "./distance-units";
import { formatDistance, formatWalkingTime } from "./format";
import type { DayStats } from "./trip-plan";

export interface TripTotals {
  dayCount: number;
  restDays: number;
  distanceM: number;
  walkingSeconds: number;
}

export function tripTotalsOf(days: DayStats[]): TripTotals {
  const walkingDays = days.filter((day) => day.kind === "walk");
  return {
    dayCount: days.length,
    restDays: days.length - walkingDays.length,
    distanceM: walkingDays.reduce((total, day) => total + day.distanceM, 0),
    walkingSeconds: walkingDays.reduce((total, day) => total + day.walkingSeconds, 0),
  };
}

/** "8 days · including 1 rest day · 163.6 km · about 36 h walking" */
export function formatTripSummary(days: DayStats[], units: DistanceUnits): string {
  const { dayCount, restDays, distanceM, walkingSeconds } = tripTotalsOf(days);
  return [
    `${dayCount} days`,
    restDays > 0 ? `including ${restDays} rest ${restDays === 1 ? "day" : "days"}` : null,
    formatDistance(distanceM, units),
    `about ${formatWalkingTime(walkingSeconds)} walking`,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** "8-day trip on the South Downs Way" */
export function tripTitle(days: DayStats[], routeName: string): string {
  return `${days.length}-day trip on the ${routeName}`;
}

/** Each walking day as distances along the route, for the profile's day bands. */
export function profileBandsOf(days: DayStats[]): { fromM: number; toM: number }[] {
  return days.flatMap((day) => (day.kind === "walk" ? [{ fromM: day.fromKm * 1000, toM: day.toKm * 1000 }] : []));
}
