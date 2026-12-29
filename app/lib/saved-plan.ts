import { PLACE_CATEGORIES, type PlaceCategory } from "./place-data";
import { MOST_WALKING_DAYS, type StarredPlace, type TripDay, type TripInputs, walkingDaysOf } from "./trip-plan";

/** A saved trip plan, as stored in `plans.plan` (docs/schema.md). Safe to import in the browser. */
export interface SavedPlan extends TripInputs {
  version: 2;
  route: { id: string; slug: string; name: string };
  starred: StarredPlace[];
  createdAt: string;
  updatedAt: string;
}

/** What the planner sends to save a plan. The server adds the route's details and the timestamps. */
export interface SavePlanRequest {
  turnstileToken: string;
  routeId: string;
  inputs: TripInputs;
  starred: StarredPlace[];
}

export class InvalidPlan extends Error {}

/** Walking days and a rest day after each night but the last. */
const MOST_DAYS = MOST_WALKING_DAYS * 2 - 1;
const MOST_STARRED = 300;
const LONGEST_ROUTE_KM = 20_000;
/** A day's end may sit a little outside the stretch, from rounding. */
const STRETCH_SLACK_KM = 0.01;
const PLACE_ID = /^osm:(node|way|relation):\d{1,20}$/;
const OSM_URL = /^https:\/\/www\.openstreetmap\.org\/(node|way|relation)\/\d{1,20}$/;

function fail(message: string): never {
  throw new InvalidPlan(message);
}

function record(value: unknown, name: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) fail(`${name} must be an object`);
  return value as Record<string, unknown>;
}

function list(value: unknown, name: string, maxLength: number): unknown[] {
  if (!Array.isArray(value)) fail(`${name} must be a list`);
  if (value.length > maxLength) fail(`${name} has too many entries`);
  return value;
}

function number(value: unknown, name: string, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max) {
    fail(`${name} must be a number from ${min} to ${max}`);
  }
  return value;
}

function text(value: unknown, name: string, maxLength: number, pattern?: RegExp): string {
  if (typeof value !== "string" || value.length > maxLength || (pattern && !pattern.test(value))) {
    fail(`${name} isn't valid`);
  }
  return value;
}

function textOrNull(value: unknown, name: string, maxLength: number): string | null {
  return value === null ? null : text(value, name, maxLength);
}

function oneOf<T extends string>(value: unknown, name: string, options: readonly T[]): T {
  if (!options.includes(value as T)) fail(`${name} must be one of ${options.join(", ")}`);
  return value as T;
}

function parseDay(value: unknown, name: string, fromKm: number, toKm: number): TripDay {
  const day = record(value, name);
  const endKm = number(day.endKm, `${name} end`, fromKm - STRETCH_SLACK_KM, toKm + STRETCH_SLACK_KM);
  if (day.rest === undefined) return { endKm };
  if (day.rest !== true) fail(`${name} rest must be true or left out`);
  return { endKm, rest: true };
}

/** Rest days come after a night: never before the first walking day, nor after the last. */
function checkRestDays(days: TripDay[]) {
  if (days[0]?.rest || days.at(-1)?.rest) fail("A rest day must come between two walking days");
  const walkingDays = walkingDaysOf(days).length;
  if (walkingDays < 1 || walkingDays > MOST_WALKING_DAYS) fail(`A plan has 1 to ${MOST_WALKING_DAYS} walking days`);
}

/** Checks the planner's inputs from an untrusted request, keeping only the fields the planner knows. */
export function parseTripInputs(value: unknown): TripInputs {
  const inputs = record(value, "inputs");
  const fromKm = number(inputs.fromKm, "fromKm", 0, LONGEST_ROUTE_KM);
  const toKm = number(inputs.toKm, "toKm", 0, LONGEST_ROUTE_KM);
  if (fromKm >= toKm) fail("fromKm must be before toKm");
  const days = list(inputs.days, "days", MOST_DAYS).map((day, index) =>
    parseDay(day, `day ${index + 1}`, fromKm, toKm),
  );
  checkRestDays(days);
  return { direction: oneOf(inputs.direction, "direction", ["forward", "reverse"] as const), fromKm, toKm, days };
}

/** Checks a starred place's snapshot, keeping only the fields a snapshot has. */
export function parseStarredPlace(value: unknown, name: string): StarredPlace {
  const place = record(value, name);
  return {
    id: text(place.id, `${name} id`, 64, PLACE_ID),
    name: textOrNull(place.name, `${name} name`, 200),
    category: oneOf(place.category, `${name} category`, PLACE_CATEGORIES as readonly PlaceCategory[]),
    lat: number(place.lat, `${name} lat`, -90, 90),
    lon: number(place.lon, `${name} lon`, -180, 180),
    kmAlongRoute: number(place.kmAlongRoute, `${name} km`, 0, LONGEST_ROUTE_KM),
    distanceOffRouteM: number(place.distanceOffRouteM, `${name} distance off the route`, 0, 10_000),
    website: textOrNull(place.website, `${name} website`, 500),
    phone: textOrNull(place.phone, `${name} phone`, 100),
    osmUrl: text(place.osmUrl, `${name} OSM link`, 100, OSM_URL),
  };
}

/** Checks a request to save a plan, keeping only the fields a saved plan has. Throws InvalidPlan if it's wrong. */
export function parseSavePlanRequest(value: unknown): SavePlanRequest {
  const request = record(value, "request");
  const starred = list(request.starred, "starred", MOST_STARRED).map((place, index) =>
    parseStarredPlace(place, `starred place ${index + 1}`),
  );
  if (new Set(starred.map((place) => place.id)).size !== starred.length) fail("A place is starred twice");
  return {
    turnstileToken: text(request.turnstileToken, "turnstileToken", 4096),
    routeId: text(request.routeId, "routeId", 100),
    inputs: parseTripInputs(request.inputs),
    starred,
  };
}
