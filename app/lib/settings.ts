import { DEFAULT_DISTANCE_UNITS, type DistanceUnits, isDistanceUnits } from "./distance-unit-definitions";

/** What someone chooses on /settings (PLAN A11). */
export interface Settings {
  distanceUnits: DistanceUnits;
}

/** What's used where nothing has been chosen. */
export const DEFAULT_SETTINGS: Settings = { distanceUnits: DEFAULT_DISTANCE_UNITS };

/**
 * Some settings: what a device or an account has chosen (a setting not chosen there falls back, account to device to
 * default), or a change to them.
 */
export type ChosenSettings = Partial<Settings>;

/** Each setting's check: whether a value is one it can take. */
const IS_VALID: { [Name in keyof Settings]: (value: unknown) => value is Settings[Name] } = {
  distanceUnits: isDistanceUnits,
};

/**
 * The valid settings in `value` (parsed JSON from a request, the database or the device), leaving out any that don't
 * exist or can't take the value given; null if `value` isn't an object at all.
 */
export function settingsIn(value: unknown): ChosenSettings | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const entries = Object.entries(value).filter(
    ([name, setting]) => Object.hasOwn(IS_VALID, name) && IS_VALID[name as keyof Settings](setting),
  );
  return Object.fromEntries(entries) as ChosenSettings;
}

/** The settings in a JSON string; none if it isn't a JSON object. */
export function settingsInJson(json: string | null): ChosenSettings {
  if (json === null) return {};
  try {
    return settingsIn(JSON.parse(json)) ?? {};
  } catch {
    return {};
  }
}
