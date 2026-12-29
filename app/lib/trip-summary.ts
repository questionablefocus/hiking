import type { DistanceUnits } from "./distance-units";
import { formatDistance, formatWalkingTime } from "./format";
import type { DayStats } from "./trip-plan";

export interface TripTotals {
  days: number;
  restDays: number;
  distanceM: number;
  walkingSeconds: number;
}

export function tripTotalsOf(days: DayStats[]): TripTotals {
  const walkingDays = days.filter((day) => day.kind === "walk");
  return {
    days: days.length,
    restDays: days.length - walkingDays.length,
    distanceM: walkingDays.reduce((total, day) => total + day.distanceM, 0),
    walkingSeconds: walkingDays.reduce((total, day) => total + day.walkingSeconds, 0),
  };
}

/** "8 days · including 1 rest day · 163.6 km · about 36 h walking" */
export function formatTripSummary(days: DayStats[], units: DistanceUnits): string {
  const { days: dayCount, restDays, distanceM, walkingSeconds } = tripTotalsOf(days);
  return [
    `${dayCount} days`,
    restDays > 0 ? `including ${restDays} rest ${restDays === 1 ? "day" : "days"}` : null,
    formatDistance(distanceM, units),
    `about ${formatWalkingTime(walkingSeconds)} walking`,
  ]
    .filter(Boolean)
    .join(" · ");
}
