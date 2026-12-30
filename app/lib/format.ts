import { DISTANCE_UNITS, type DistanceUnits } from "./distance-units";
import { isMultiDay, recommendedDays } from "./walking-time";

const SECONDS_PER_MINUTE = 60;
const SECONDS_PER_HOUR = 3600;

/**
 * Number formats by decimal places, made once: each `toLocaleString` with options builds a new Intl.NumberFormat,
 * which was the costliest thing in rendering a list of routes on the server.
 */
const numberFormats = new Map<number, Intl.NumberFormat>();

function formatNumber(value: number, fractionDigits: number): string {
  let format = numberFormats.get(fractionDigits);
  if (!format) {
    format = new Intl.NumberFormat("en-GB", {
      maximumFractionDigits: fractionDigits,
      minimumFractionDigits: fractionDigits,
    });
    numberFormats.set(fractionDigits, format);
  }
  return format.format(value);
}

const roundNumberFormat = new Intl.NumberFormat("en-GB");

export function distanceInUnits(metres: number, units: DistanceUnits): number {
  return metres / DISTANCE_UNITS[units].metresPerUnit;
}

export function heightInUnits(metres: number, units: DistanceUnits): number {
  return metres / DISTANCE_UNITS[units].metresPerHeightUnit;
}

/** "163.6 km" or "101.6 mi". Whole numbers from 1,000 up. */
export function formatDistance(metres: number, units: DistanceUnits): string {
  const distance = distanceInUnits(metres, units);
  return `${formatNumber(distance, distance >= 1000 ? 0 : 1)} ${DISTANCE_UNITS[units].abbreviation}`;
}

/** "3,929 m" or "12,890 ft". */
export function formatHeight(metres: number, units: DistanceUnits): string {
  return `${formatNumber(heightInUnits(metres, units), 0)} ${DISTANCE_UNITS[units].heightAbbreviation}`;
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
export function formatDate(isoTime: string): string {
  return new Date(isoTime).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

/** "7 days" for a route that takes more than a day's walking, otherwise its walking time, e.g. "about 4 h". */
export function formatWalkingEffort(walkingSeconds: number): string {
  return isMultiDay(walkingSeconds)
    ? `${recommendedDays(walkingSeconds)} days`
    : `about ${formatWalkingTime(walkingSeconds)}`;
}

/** A short distance, such as how far a place is off the route: "350 m" or "1.2 km", "0.2 mi" or "1.2 mi". */
export function formatShortDistance(metres: number, units: DistanceUnits): string {
  if (units === "km" && metres < 1000) return `${Math.round(metres / 10) * 10} m`;
  return formatDistance(metres, units);
}

/** A distance chosen from a few round values: "1 km", "2 km", "5 km", or "0.6 mi", "1.2 mi", "3.1 mi". */
export function formatRoundDistance(metres: number, units: DistanceUnits): string {
  const distance = Math.round(distanceInUnits(metres, units) * 10) / 10;
  return `${roundNumberFormat.format(distance)} ${DISTANCE_UNITS[units].abbreviation}`;
}
