import { type DistanceUnits, isDistanceUnits } from "./distance-unit-definitions";

/**
 * What someone chooses on /settings (PLAN A11), as kept with their account. Every setting is optional: one that's not
 * set falls back to what this device has, then to the default.
 */
export interface Settings {
  distanceUnits?: DistanceUnits;
}

/** The valid settings in `value` (parsed JSON from a request or the database); anything else is left out. */
export function settingsIn(value: unknown): Settings {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return {};
  const distanceUnits: unknown = Reflect.get(value, "distanceUnits");
  return isDistanceUnits(distanceUnits) ? { distanceUnits } : {};
}
