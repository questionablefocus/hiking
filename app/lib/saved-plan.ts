import { PLACE_CATEGORIES, type PlaceCategory } from "./place-data";
import type { DayEndChoice, DayTarget, OvernightRules, PlaceOnTrip, TripInputs, TripPace } from "./trip-planner";

/** A saved trip plan, as stored in `plans.plan` (docs/schema.md). Safe to import in the browser. */
export interface SavedPlanV1 {
  version: 1;
  route: { id: string; slug: string; name: string };
  inputs: TripInputs;
  /** Where each night was spent when the plan was saved, keyed by night number. */
  overnights: Record<number, PlaceOnTrip>;
  createdAt: string;
  updatedAt: string;
}

/** What the planner sends to save a plan. The server adds the route's details and the timestamps. */
export interface SavePlanRequest {
  turnstileToken: string;
  routeId: string;
  inputs: TripInputs;
  overnights: Record<number, PlaceOnTrip>;
}

export class InvalidPlan extends Error {}

const MOST_DAYS = 200;
const PLACE_ID = /^osm:(node|way|relation):\d{1,20}$/;
const OSM_URL = /^https:\/\/www\.openstreetmap\.org\/(node|way|relation)\/\d{1,20}$/;
const OVERNIGHT_DISTANCES_M: ReadonlySet<unknown> = new Set([1000, 2000, 5000]);

function fail(message: string): never {
  throw new InvalidPlan(message);
}

function record(value: unknown, name: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) fail(`${name} must be an object`);
  return value as Record<string, unknown>;
}

function number(value: unknown, name: string, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max) {
    fail(`${name} must be a number from ${min} to ${max}`);
  }
  return value;
}

function wholeNumber(value: unknown, name: string, min: number, max: number): number {
  const parsed = number(value, name, min, max);
  if (!Number.isInteger(parsed)) fail(`${name} must be a whole number`);
  return parsed;
}

function text(value: unknown, name: string, maxLength: number, pattern?: RegExp): string {
  if (typeof value !== "string" || value.length > maxLength || (pattern && !pattern.test(value))) {
    fail(`${name} isn't valid`);
  }
  return value;
}

function oneOf<T extends string>(value: unknown, name: string, options: readonly T[]): T {
  if (!options.includes(value as T)) fail(`${name} must be one of ${options.join(", ")}`);
  return value as T;
}

/** A record keyed by day or night number (1 to the most days), with each value parsed by `parseValue`. */
function byDay<T>(
  value: unknown,
  name: string,
  parseValue: (entry: unknown, entryName: string) => T,
): Record<number, T> {
  const entries = Object.entries(record(value, name));
  if (entries.length > MOST_DAYS) fail(`${name} has too many days`);
  return Object.fromEntries(
    entries.map(([key, entry]) => {
      const day = wholeNumber(Number(key), `${name} day`, 1, MOST_DAYS);
      return [day, parseValue(entry, `${name} ${day}`)];
    }),
  );
}

function parseDayTarget(value: unknown, name: string): DayTarget {
  const target = record(value, name);
  const kind = oneOf(target.kind, `${name} kind`, ["distance", "time"] as const);
  return kind === "distance"
    ? { kind, km: number(target.km, `${name} km`, 0.5, 200) }
    : { kind, hours: number(target.hours, `${name} hours`, 0.5, 24) };
}

function parsePace(value: unknown): TripPace {
  const pace = record(value, "pace");
  if (pace.kind === "days") return { kind: "days", days: wholeNumber(pace.days, "days", 1, MOST_DAYS) };
  return parseDayTarget(pace, "pace");
}

function parseRules(value: unknown): OvernightRules {
  const rules = record(value, "rules");
  return {
    preference: oneOf(rules.preference, "preference", ["any", "campsites", "indoor"] as const),
    indoorEveryNthNight:
      rules.indoorEveryNthNight === null ? null : wholeNumber(rules.indoorEveryNthNight, "indoor every", 2, 10),
    maxOffRouteM: OVERNIGHT_DISTANCES_M.has(rules.maxOffRouteM)
      ? (rules.maxOffRouteM as number)
      : fail("maxOffRouteM must be 1000, 2000 or 5000"),
  };
}

function parseDayEnd(value: unknown, name: string): DayEndChoice {
  const choice = record(value, name);
  const kind = oneOf(choice.kind, `${name} kind`, ["place", "km"] as const);
  return kind === "place"
    ? { kind, placeId: text(choice.placeId, `${name} place`, 64, PLACE_ID) }
    : { kind, km: number(choice.km, `${name} km`, 0, 20_000) };
}

/** Checks the planner's inputs from an untrusted request, keeping only the fields the planner knows. */
export function parseTripInputs(value: unknown): TripInputs {
  const inputs = record(value, "inputs");
  const fromKm = number(inputs.fromKm, "fromKm", 0, 20_000);
  const toKm = number(inputs.toKm, "toKm", 0, 20_000);
  if (fromKm >= toKm) fail("fromKm must be before toKm");
  const restAfterNights = Array.isArray(inputs.restAfterNights)
    ? inputs.restAfterNights
    : fail("restAfterNights must be a list");
  if (restAfterNights.length > MOST_DAYS) fail("Too many rest days");
  return {
    direction: oneOf(inputs.direction, "direction", ["forward", "reverse"] as const),
    fromKm,
    toKm,
    pace: parsePace(inputs.pace),
    dayTargets: byDay(inputs.dayTargets, "dayTargets", parseDayTarget),
    restAfterNights: restAfterNights.map((night) => wholeNumber(night, "rest night", 1, MOST_DAYS)),
    rules: parseRules(inputs.rules),
    dayEnds: byDay(inputs.dayEnds, "dayEnds", parseDayEnd),
  };
}

function parsePlaceOnTrip(value: unknown, name: string): PlaceOnTrip {
  const stop = record(value, name);
  const place = record(stop.place, `${name} place`);
  return {
    place: {
      id: text(place.id, `${name} id`, 64, PLACE_ID),
      name: place.name === null ? null : text(place.name, `${name} name`, 200),
      category: oneOf(place.category, `${name} category`, PLACE_CATEGORIES as readonly PlaceCategory[]),
      lat: number(place.lat, `${name} lat`, -90, 90),
      lon: number(place.lon, `${name} lon`, -180, 180),
    },
    website: stop.website === null ? null : text(stop.website, `${name} website`, 500),
    osmUrl: text(stop.osmUrl, `${name} OSM link`, 100, OSM_URL),
    km: number(stop.km, `${name} km`, 0, 20_000),
    distanceOffRouteM: number(stop.distanceOffRouteM, `${name} distance off the route`, 0, 10_000),
  };
}

/** Checks a request to save a plan, keeping only the fields a saved plan has. Throws InvalidPlan if it's wrong. */
export function parseSavePlanRequest(value: unknown): SavePlanRequest {
  const request = record(value, "request");
  return {
    turnstileToken: text(request.turnstileToken, "turnstileToken", 4096),
    routeId: text(request.routeId, "routeId", 100),
    inputs: parseTripInputs(request.inputs),
    overnights: byDay(request.overnights, "overnights", parsePlaceOnTrip),
  };
}
