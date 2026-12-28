import { useSyncExternalStore } from "react";

export const DISTANCE_UNITS = {
  km: { abbreviation: "km", name: "Kilometres", pluralNoun: "kilometres", scaleUnit: "metric" },
  mi: { abbreviation: "mi", name: "Miles", pluralNoun: "miles", scaleUnit: "imperial" },
} as const;

export type DistanceUnits = keyof typeof DISTANCE_UNITS;

export const DEFAULT_DISTANCE_UNITS: DistanceUnits = "km";
const STORAGE_KEY = "hiking:distance-units";

const subscribers = new Set<() => void>();

function isDistanceUnits(value: unknown): value is DistanceUnits {
  return typeof value === "string" && Object.hasOwn(DISTANCE_UNITS, value);
}

function readStoredDistanceUnits(): DistanceUnits {
  try {
    const storedUnits = window.localStorage.getItem(STORAGE_KEY);
    return isDistanceUnits(storedUnits) ? storedUnits : DEFAULT_DISTANCE_UNITS;
  } catch {
    return DEFAULT_DISTANCE_UNITS;
  }
}

function subscribeToDistanceUnits(onChange: () => void) {
  subscribers.add(onChange);
  window.addEventListener("storage", onChange);
  return () => {
    subscribers.delete(onChange);
    window.removeEventListener("storage", onChange);
  };
}

function storeDistanceUnits(units: DistanceUnits) {
  try {
    window.localStorage.setItem(STORAGE_KEY, units);
  } catch {
    // Storage can be unavailable (private browsing, quota). The choice then lasts until reload.
  }
  for (const notify of subscribers) notify();
}

/**
 * The user's preferred distance units, remembered on this device.
 * The server always renders the default; the stored choice applies after hydration.
 */
export function useDistanceUnits(): [DistanceUnits, (units: DistanceUnits) => void] {
  const units = useSyncExternalStore(subscribeToDistanceUnits, readStoredDistanceUnits, () => DEFAULT_DISTANCE_UNITS);
  return [units, storeDistanceUnits];
}
