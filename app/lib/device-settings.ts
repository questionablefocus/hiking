import { type ChosenSettings, settingsIn, settingsInJson } from "./settings";

/** The settings chosen on this device, as one JSON object in the same shape as an account's. */
export const DEVICE_SETTINGS_KEY = "hiking:settings";
/** Where distance units were kept before the settings page (A11): still read, so an earlier choice carries over. */
const EARLIER_UNITS_KEY = "hiking:distance-units";

const subscribers = new Set<() => void>();
const NOTHING_CHOSEN: ChosenSettings = {};
/** Changes that couldn't be stored (private browsing, a full quota): they last until the page reloads. */
let unstorableChanges: ChosenSettings = {};
let latestRead: { source: string; settings: ChosenSettings } | null = null;

function stored(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** This device's settings: the same object until they change, as React's useSyncExternalStore needs. */
export function readDeviceSettings(): ChosenSettings {
  const settingsJson = stored(DEVICE_SETTINGS_KEY);
  const earlierUnits = stored(EARLIER_UNITS_KEY);
  const source = JSON.stringify([settingsJson, earlierUnits, unstorableChanges]);
  if (latestRead?.source !== source) {
    const earlier = settingsIn({ distanceUnits: earlierUnits }) ?? {};
    latestRead = { source, settings: { ...earlier, ...settingsInJson(settingsJson), ...unstorableChanges } };
  }
  return latestRead.settings;
}

/** None: the server renders the defaults (or a signed-in person's), the same page for every signed-out visitor. */
export function readNoDeviceSettings(): ChosenSettings {
  return NOTHING_CHOSEN;
}

/** Calls `onChange` when this device's settings change, here or in another tab. Returns the unsubscribe. */
export function subscribeToDeviceSettings(onChange: () => void): () => void {
  subscribers.add(onChange);
  window.addEventListener("storage", onChange);
  return () => {
    subscribers.delete(onChange);
    window.removeEventListener("storage", onChange);
  };
}

/** Keeps a change on this device. */
export function changeDeviceSettings(change: ChosenSettings) {
  const next = { ...readDeviceSettings(), ...change };
  try {
    window.localStorage.setItem(DEVICE_SETTINGS_KEY, JSON.stringify(next));
  } catch {
    unstorableChanges = { ...unstorableChanges, ...change };
  }
  for (const notify of subscribers) notify();
}
