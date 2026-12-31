import { useCallback, useSyncExternalStore } from "react";

import { useAccountSettings } from "./account-settings";
import { DEFAULT_DISTANCE_UNITS, type DistanceUnits, isDistanceUnits } from "./distance-unit-definitions";

export { DEFAULT_DISTANCE_UNITS, DISTANCE_UNITS, type DistanceUnits } from "./distance-unit-definitions";

const STORAGE_KEY = "hiking:distance-units";

const subscribers = new Set<() => void>();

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
 * The user's preferred distance units, chosen on /settings: the signed-in person's account's, else this device's.
 * Signed in, the server renders their units; signed out, it renders the default (one page for everyone, so the page
 * cache can keep it), and the device's choice applies after hydration.
 */
export function useDistanceUnits(): [DistanceUnits, (units: DistanceUnits) => void] {
  const { settings: accountSettings, change: changeAccountSettings } = useAccountSettings();
  const accountUnits = accountSettings?.distanceUnits;
  const units = useSyncExternalStore(
    subscribeToDistanceUnits,
    () => accountUnits ?? readStoredDistanceUnits(),
    () => accountUnits ?? DEFAULT_DISTANCE_UNITS,
  );
  const setUnits = useCallback(
    (chosen: DistanceUnits) => {
      storeDistanceUnits(chosen);
      changeAccountSettings({ distanceUnits: chosen });
    },
    [changeAccountSettings],
  );
  return [units, setUnits];
}
