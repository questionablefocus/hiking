import { DISTANCE_UNITS, type DistanceUnits } from "./distance-unit-definitions";
import { walkingEffortOf } from "./walking-time";

const SECONDS_PER_MINUTE = 60;
const SECONDS_PER_HOUR = 3600;

// Made once: each toLocaleString with options builds a new Intl.NumberFormat, the costliest part of server-rendering
// a list of routes.
const WHOLE_NUMBER = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 0 });
const ONE_DECIMAL_PLACE = new Intl.NumberFormat("en-GB", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const UP_TO_THREE_DECIMAL_PLACES = new Intl.NumberFormat("en-GB");

export function distanceInUnits(metres: number, units: DistanceUnits): number {
  return metres / DISTANCE_UNITS[units].metresPerUnit;
}

export function heightInUnits(metres: number, units: DistanceUnits): number {
  return metres / DISTANCE_UNITS[units].metresPerHeightUnit;
}

/** "163.6 km" or "101.6 mi". Whole numbers from 1,000 up. */
export function formatDistance(metres: number, units: DistanceUnits): string {
  const distance = distanceInUnits(metres, units);
  return `${(distance >= 1000 ? WHOLE_NUMBER : ONE_DECIMAL_PLACE).format(distance)} ${DISTANCE_UNITS[units].abbreviation}`;
}

/** "3,929 m" or "12,890 ft". */
export function formatHeight(metres: number, units: DistanceUnits): string {
  return `${WHOLE_NUMBER.format(heightInUnits(metres, units))} ${DISTANCE_UNITS[units].heightAbbreviation}`;
}

/** "45 min", "3 h 20 min" or, from 10 hours up, "36 h". */
export function formatWalkingTime(seconds: number): string {
  const totalMinutes = Math.round(seconds / SECONDS_PER_MINUTE);
  if (totalMinutes < 60) return `${totalMinutes} min`;
  if (seconds >= 10 * SECONDS_PER_HOUR) return `${Math.round(seconds / SECONDS_PER_HOUR)} h`;
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return minutes === 0 ? `${hours} h` : `${hours} h ${minutes} min`;
}

/** "28 December 2026", from an ISO 8601 time, in UTC so the server and browser agree. */
/** A date in the browser's own time zone, such as when it kept something: "31 December 2026". */
export function formatLocalDate(isoTime: string): string {
  return new Date(isoTime).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
}

export function formatDate(isoTime: string): string {
  return new Date(isoTime).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

/** "about 5 months" or "about 5½ months", to the nearest half month. */
/** "5½ months", to the nearest half month. */
export function formatMonthsShort(months: number): string {
  const halves = Math.max(1, Math.round(months * 2));
  const whole = Math.floor(halves / 2);
  const amount = halves % 2 === 0 ? `${whole}` : whole === 0 ? "½" : `${whole}½`;
  return `${amount} ${halves === 2 ? "month" : "months"}`;
}

/** "about 5½ months". */
export function formatMonths(months: number): string {
  return `about ${formatMonthsShort(months)}`;
}

/**
 * "about 5 months" for a thru-hike (isThruHike), "7 days" for a route that takes more than a day's walking, otherwise
 * its walking time, e.g. "about 4 h". `thruHikeTimeFactor` is the route's, from the overview (1 for most routes).
 */
export function formatWalkingEffort(walkingSeconds: number, thruHikeTimeFactor = 1): string {
  const effort = walkingEffortOf(walkingSeconds, thruHikeTimeFactor);
  if (effort.kind === "thru-hike") return formatMonths(effort.thruHike.months);
  return effort.kind === "multi-day" ? `${effort.days} days` : `about ${formatWalkingTime(walkingSeconds)}`;
}

/** A short distance, such as how far a place is off the route: "350 m" or "1.2 km", "0.2 mi" or "1.2 mi". */
export function formatShortDistance(metres: number, units: DistanceUnits): string {
  if (units === "km") {
    const roundedM = Math.round(metres / 10) * 10;
    if (roundedM < 1000) return `${roundedM} m`;
  }
  return formatDistance(metres, units);
}

/** A distance chosen from a few round values: "1 km", "2 km", "5 km", or "0.6 mi", "1.2 mi", "3.1 mi". */
export function formatRoundDistance(metres: number, units: DistanceUnits): string {
  const distance = Math.round(distanceInUnits(metres, units) * 10) / 10;
  return `${UP_TO_THREE_DECIMAL_PLACES.format(distance)} ${DISTANCE_UNITS[units].abbreviation}`;
}

/** "1 place", "4 places": a count and its noun, made plural with an s. */
export function countOf(count: number, noun: string): string {
  return `${count} ${count === 1 ? noun : `${noun}s`}`;
}
