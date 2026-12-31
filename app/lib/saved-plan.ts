import { PLACE_CATEGORIES, type PlaceCategory } from "./place-data";
import {
  daysFrom,
  mostWalkingDaysFor,
  SHORTEST_DAY_KM,
  type StarredPlace,
  type TripDay,
  type TripInputs,
} from "./trip-plan";
import type { TripStretch } from "./trip-track";

/** The version of the saved plan format: the first planner's plans were version 1, and aren't shown any more. */
export const PLAN_VERSION = 2;

/** A saved trip plan, as stored in `plans.plan` (docs/schema.md). Safe to import in the browser. */
export interface SavedPlan {
  version: typeof PLAN_VERSION;
  route: { id: string; slug: string; name: string };
  inputs: TripInputs;
  starred: StarredPlace[];
  createdAt: string;
  updatedAt: string;
}

/** What a plan holds that its owner changes: its days and the places starred. */
export type PlanContent = Pick<SavedPlan, "inputs" | "starred">;

/** What the planner sends to save a plan. The server adds the route's details and the timestamps. */
export interface SavePlanRequest extends PlanContent {
  /** A Cloudflare Turnstile token: needed from someone signed out (only where signing in is off), null when signed in. */
  turnstileToken: string | null;
  routeId: string;
}

export class InvalidPlan extends Error {}

/** Five a night for a 200-night trip, such as a whole Pacific Crest Trail. */
export const MOST_STARRED = 1000;
/**
 * A save request with the most starred places (typically 300 to 500 bytes each) and a long trip's days (about 22 bytes
 * each: a 200-day plan's are under 5 KB), with room to spare. Stored as one row, far below D1's 2 MB.
 */
export const MOST_PLAN_REQUEST_BYTES = 512 * 1024;
const LONGEST_ROUTE_KM = 20_000;
/** OpenStreetMap's longest tag value, for names and phone numbers. */
const LONGEST_TAG_VALUE = 255;
/** An unnamed place's label: two tag values (who runs it and its street or town) and a few words. */
const LONGEST_UNNAMED_LABEL = 2 * LONGEST_TAG_VALUE + 50;
/** Day ends may differ this much from where they should be, from rounding. */
const KM_SLACK = 0.01;
const PLACE_ID = /^osm:(node|way|relation):\d{1,20}$/;
const OSM_URL = /^https:\/\/www\.openstreetmap\.org\/(node|way|relation)\/\d{1,20}$/;

/** The most walking days the stretch can have, and a rest day after each night but the last. */
function mostDaysFor(stretch: TripStretch): number {
  return mostWalkingDaysFor(stretch) * 2 - 1;
}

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

function nonEmptyText(value: unknown, name: string, maxLength: number): string {
  const checked = text(value, name, maxLength);
  if (checked.trim().length === 0) fail(`${name} isn't valid`);
  return checked;
}

function textOrNull(value: unknown, name: string, maxLength: number): string | null {
  return value === null ? null : text(value, name, maxLength);
}

function oneOf<T extends string>(value: unknown, name: string, options: readonly T[]): T {
  if (!options.includes(value as T)) fail(`${name} must be one of ${options.join(", ")}`);
  return value as T;
}

function parseDay(value: unknown, name: string): TripDay {
  const day = record(value, name);
  const endKm = number(day.endKm, `${name} end`, 0, LONGEST_ROUTE_KM);
  if (day.rest === undefined) return { endKm };
  if (day.rest !== true) fail(`${name} rest must be true or left out`);
  return { endKm, rest: true };
}

/**
 * Checks a plan's days and rebuilds them from where each walking day ends and which nights are followed by a rest
 * day, the planner's own form: in walking order, the last ending at the end of the stretch, a rest day only between
 * two walking days and spent where the day before it ended.
 */
function checkedDays(days: TripDay[], { direction, fromKm, toKm }: Omit<TripInputs, "days">): TripDay[] {
  const walkingEnds: number[] = [];
  const restNights: number[] = [];
  for (const [index, day] of days.entries()) {
    if (!day.rest) {
      walkingEnds.push(day.endKm);
      continue;
    }
    const previous = days[index - 1];
    if (!previous || previous.rest || index === days.length - 1) fail("A rest day must come between two walking days");
    if (Math.abs(day.endKm - previous.endKm) > KM_SLACK) fail("A rest day is spent where the day before it ended");
    restNights.push(walkingEnds.length);
  }
  const mostWalkingDays = mostWalkingDaysFor({ direction, fromKm, toKm });
  if (walkingEnds.length < 1 || walkingEnds.length > mostWalkingDays) {
    fail(`This stretch can have 1 to ${mostWalkingDays} walking days`);
  }
  const walked = walkingEnds.map((endKm) => (direction === "forward" ? endKm - fromKm : toKm - endKm));
  if (walked.some((walkedKm, index) => walkedKm <= (walked[index - 1] ?? 0))) {
    fail("Each day must end further along than the day before");
  }
  if (Math.abs(walked.at(-1)! - (toKm - fromKm)) > KM_SLACK) fail("The last day must end at the end of the stretch");
  return daysFrom(walkingEnds, restNights);
}

/** Checks the planner's inputs from an untrusted request, keeping only the fields the planner knows. */
export function parseTripInputs(value: unknown): TripInputs {
  const inputs = record(value, "inputs");
  const fromKm = number(inputs.fromKm, "fromKm", 0, LONGEST_ROUTE_KM);
  const toKm = number(inputs.toKm, "toKm", 0, LONGEST_ROUTE_KM);
  if (fromKm >= toKm) fail("fromKm must be before toKm");
  if (toKm - fromKm < SHORTEST_DAY_KM) fail(`A stretch must be at least ${SHORTEST_DAY_KM} km long`);
  const direction = oneOf(inputs.direction, "direction", ["forward", "reverse"] as const);
  const days = list(inputs.days, "days", mostDaysFor({ direction, fromKm, toKm })).map((day, index) =>
    parseDay(day, `day ${index + 1}`),
  );
  return { direction, fromKm, toKm, days: checkedDays(days, { direction, fromKm, toKm }) };
}

/** Checks a starred place's snapshot, keeping only the fields a snapshot has. */
export function parseStarredPlace(value: unknown, name: string): StarredPlace {
  const place = record(value, name);
  return {
    id: text(place.id, `${name} id`, 64, PLACE_ID),
    name: textOrNull(place.name, `${name} name`, LONGEST_TAG_VALUE),
    // Plans saved before unnamed places had labels don't have one.
    unnamedLabel:
      place.unnamedLabel === undefined ? null : textOrNull(place.unnamedLabel, `${name} label`, LONGEST_UNNAMED_LABEL),
    category: oneOf(place.category, `${name} category`, PLACE_CATEGORIES as readonly PlaceCategory[]),
    lat: number(place.lat, `${name} lat`, -90, 90),
    lon: number(place.lon, `${name} lon`, -180, 180),
    kmAlongRoute: number(place.kmAlongRoute, `${name} km`, 0, LONGEST_ROUTE_KM),
    distanceOffRouteM: number(place.distanceOffRouteM, `${name} distance off the route`, 0, 10_000),
    website: textOrNull(place.website, `${name} website`, 2000),
    phone: textOrNull(place.phone, `${name} phone`, LONGEST_TAG_VALUE),
    osmUrl: text(place.osmUrl, `${name} OSM link`, 100, OSM_URL),
  };
}

/** The route's length and its profile's can differ a little: a plan may reach this far past the route's end. */
export const ROUTE_LENGTH_SLACK_KM = 1;

/** Whether a plan's days and starred places fit in a saved plan (`MOST_PLAN_REQUEST_BYTES`, well within a D1 row). */
export function isWithinPlanSize(content: PlanContent): boolean {
  return JSON.stringify(content).length <= MOST_PLAN_REQUEST_BYTES;
}

/** Checks a plan's days and starred places from an untrusted source, keeping only those fields. Throws InvalidPlan. */
export function parsePlanContent(value: unknown): PlanContent {
  const request = record(value, "request");
  const starred = list(request.starred, "starred", MOST_STARRED).map((place, index) =>
    parseStarredPlace(place, `starred place ${index + 1}`),
  );
  if (new Set(starred.map((place) => place.id)).size !== starred.length) fail("A place is starred twice");
  return { inputs: parseTripInputs(request.inputs), starred };
}

/** What a plan's editor sends to save its changes: the plan's days and stars, and the save they were made to. */
export interface PlanChanges extends PlanContent {
  /** The `updatedAt` of the save the editor last had: if the plan has been saved since, elsewhere, these are refused. */
  basedOn: string;
}

/** Checks a request to save changes to a plan. Throws InvalidPlan if it's wrong. */
export function parsePlanChanges(value: unknown): PlanChanges {
  return { ...parsePlanContent(value), basedOn: text(record(value, "request").basedOn, "basedOn", 40) };
}

/** Checks a request to save a plan, keeping only the fields a saved plan has. Throws InvalidPlan if it's wrong. */
export function parseSavePlanRequest(value: unknown): SavePlanRequest {
  const request = record(value, "request");
  return {
    turnstileToken:
      request.turnstileToken === null ? null : nonEmptyText(request.turnstileToken, "turnstileToken", 4096),
    routeId: nonEmptyText(request.routeId, "routeId", 100),
    ...parsePlanContent(request),
  };
}
