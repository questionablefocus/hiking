/** Distance units and what they're called. Free of React, so the server and Worker tests can import it. */

/** Each choice covers distances and heights: kilometres with metres, or miles with feet. */
export const DISTANCE_UNITS = {
  km: {
    abbreviation: "km",
    /** A point along a route, as in "km 42.3". */
    markerName: "km",
    name: "Kilometres",
    pluralNoun: "kilometres",
    scaleUnit: "metric",
    metresPerUnit: 1000,
    heightAbbreviation: "m",
    metresPerHeightUnit: 1,
  },
  mi: {
    abbreviation: "mi",
    markerName: "mile",
    name: "Miles",
    pluralNoun: "miles",
    scaleUnit: "imperial",
    metresPerUnit: 1609.344,
    heightAbbreviation: "ft",
    metresPerHeightUnit: 0.3048,
  },
} as const;

export type DistanceUnits = keyof typeof DISTANCE_UNITS;

export const DEFAULT_DISTANCE_UNITS: DistanceUnits = "km";

export function isDistanceUnits(value: unknown): value is DistanceUnits {
  return typeof value === "string" && Object.hasOwn(DISTANCE_UNITS, value);
}
