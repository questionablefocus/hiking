import { DEFAULT_DISTANCE_UNITS, type DistanceUnits, isDistanceUnits } from "./distance-unit-definitions";
import {
  DEFAULT_PLACES_RADIUS_M,
  isPlacesRadiusM,
  type PlaceCategory,
  placeCategoriesIn,
  type PlacesRadiusM,
} from "./place-data";
import { type RouteSection, routeSectionsIn } from "./route-sections";

/** What someone chooses on /settings (PLAN A11). */
export interface Settings {
  distanceUnits: DistanceUnits;
  /** The kinds of place shown along routes: none until chosen, so a route opens with just the route (PLAN A3.1). */
  placeCategories: readonly PlaceCategory[];
  /** How far from a route to show them (shops and post offices are always looked for further: RESUPPLY_RADIUS_M). */
  placesRadiusM: PlacesRadiusM;
  /** How a new plan is split into days: into each route's recommended days, or at the usual distance a day. */
  newPlanDays: NewPlanDays;
  /** How far someone usually walks in a day, used when `newPlanDays` says so. */
  usualDayDistanceM: number;
  /** The kinds of place the planner shows near each night to start with. */
  nightPlaceCategories: readonly PlaceCategory[];
  /** The route page's sections someone has hidden (route-sections.ts): none until they hide some. */
  hiddenRouteSections: readonly RouteSection[];
}

export const NEW_PLAN_DAYS = ["recommended", "usualDistance"] as const;
export type NewPlanDays = (typeof NEW_PLAN_DAYS)[number];

/** The usual distance a day someone can choose, in metres, kept to whole 100 m steps, and where it starts. */
export const USUAL_DAY_DISTANCE_M = { shortest: 5000, longest: 60000, step: 100, first: 20000 } as const;

function usualDayDistanceIn(value: unknown): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
  const { shortest, longest, step } = USUAL_DAY_DISTANCE_M;
  return value >= shortest && value <= longest ? Math.round(value / step) * step : undefined;
}

/** What's used where nothing has been chosen. */
export const DEFAULT_SETTINGS: Settings = {
  distanceUnits: DEFAULT_DISTANCE_UNITS,
  placeCategories: [],
  placesRadiusM: DEFAULT_PLACES_RADIUS_M,
  newPlanDays: "recommended",
  usualDayDistanceM: USUAL_DAY_DISTANCE_M.first,
  nightPlaceCategories: [],
  hiddenRouteSections: [],
};

/**
 * Some settings: what a device or an account has chosen (a setting not chosen there falls back, account to device to
 * default), or a change to them.
 */
export type ChosenSettings = Partial<Settings>;

/** Each setting's reader: the value it can take from what was given, or undefined if there's none. */
const READERS: { [Name in keyof Settings]: (value: unknown) => Settings[Name] | undefined } = {
  distanceUnits: (value) => (isDistanceUnits(value) ? value : undefined),
  // Kinds of place that don't exist (or no longer do) are left out, keeping the rest.
  placeCategories: (value) => placeCategoriesIn(value) ?? undefined,
  placesRadiusM: (value) => (isPlacesRadiusM(value) ? value : undefined),
  newPlanDays: (value) => NEW_PLAN_DAYS.find((choice) => choice === value),
  usualDayDistanceM: usualDayDistanceIn,
  nightPlaceCategories: (value) => placeCategoriesIn(value) ?? undefined,
  hiddenRouteSections: (value) => routeSectionsIn(value) ?? undefined,
};

function isSettingName(name: string): name is keyof Settings {
  return Object.hasOwn(READERS, name);
}

/**
 * The valid settings in `value` (parsed JSON from a request, the database or the device), leaving out any that don't
 * exist or can't take the value given; null if `value` isn't an object at all.
 */
export function settingsIn(value: unknown): ChosenSettings | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const readable = Object.entries(value).flatMap(([name, given]) => {
    const setting = isSettingName(name) ? READERS[name](given) : undefined;
    return setting === undefined ? [] : [[name, setting] as const];
  });
  return Object.fromEntries(readable);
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
