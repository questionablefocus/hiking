import { NEAR_POINT_WINDOW_M, type PlaceAlongRoute, type PlaceCategory } from "./place-data";
import { climbBetween, secondsAt, type TripStretch, tripTrack } from "./trip-track";
import type { ElevationProfile } from "./walking-time";

/**
 * Planning a trip (PLAN A4.2): the person decides and the app shows the options. A plan is the stretch walked
 * and where each day ends. The planner never picks a place; places near each night's stop are shown, and the ones
 * starred are kept with the plan as snapshots, independent of the places data.
 */

/** A day of the trip: a walking day ending at `endKm` (route km), or a rest day spent where the last one ended. */
export interface TripDay {
  endKm: number;
  rest?: true;
}

export interface TripInputs extends TripStretch {
  /** In walking order. The last walking day ends at the end of the stretch. */
  days: TripDay[];
}

/** A place starred into the plan, as it was when starred (PLAN 1.7): enough to show it without the places data. */
export interface StarredPlace {
  id: string;
  name: string | null;
  /** What to call it if it has no name, from its OSM tags (see unnamedPlaceLabel). */
  unnamedLabel: string | null;
  category: PlaceCategory;
  lat: number;
  lon: number;
  kmAlongRoute: number;
  distanceOffRouteM: number;
  website: string | null;
  phone: string | null;
  osmUrl: string;
}

/** A walking day as the plan alone says it: where it starts and ends, and how far that is. */
export interface WalkingDayOutline {
  kind: "walk";
  dayNumber: number;
  walkingDayNumber: number;
  /** Route km where the day starts and ends, in walking order (so `fromKm` > `toKm` walking in reverse). */
  fromKm: number;
  toKm: number;
  distanceM: number;
  isLastDay: boolean;
}

/** How hard a walking day is, worked out from the route's elevation profile. */
export interface DayEffort {
  ascentM: number;
  descentM: number;
  walkingSeconds: number;
}

export type WalkingDayStats = WalkingDayOutline & DayEffort;
export type RestDayStats = { kind: "rest"; dayNumber: number; afterNight: number; atKm: number };

/** The days as the plan alone says them, without the profile: what a saved plan's page shows before it loads. */
export type DayOutline = WalkingDayOutline | RestDayStats;
export type DayStats = WalkingDayStats | RestDayStats;

export function hasEffort(day: WalkingDayOutline): day is WalkingDayStats {
  return "walkingSeconds" in day;
}

/** No day is shorter than this when someone moves a day's end. */
export const SHORTEST_DAY_KM = 0.5;

/** A day's distance moves in steps this long, dragged or typed. */
export const DAY_DISTANCE_STEP_KM = 0.1;

/** More walking days than this isn't a trip the planner can help with (and each night means places lookups). */
export const MOST_WALKING_DAYS = 40;

function startKmOf({ direction, fromKm, toKm }: TripStretch): number {
  return direction === "forward" ? fromKm : toKm;
}

function endKmOf({ direction, fromKm, toKm }: TripStretch): number {
  return direction === "forward" ? toKm : fromKm;
}

/** Route km after walking `walkedKm` from the start of the stretch. */
function kmAfter(stretch: TripStretch, walkedKm: number): number {
  return startKmOf(stretch) + (stretch.direction === "forward" ? walkedKm : -walkedKm);
}

/** How far along the stretch, in walking order, a route km is. */
function walkedKmAt(stretch: TripStretch, km: number): number {
  return stretch.direction === "forward" ? km - stretch.fromKm : stretch.toKm - km;
}

function stretchLengthKm({ fromKm, toKm }: TripStretch): number {
  return toKm - fromKm;
}

/** The most walking days a stretch can be split into: as many as fit with no day shorter than SHORTEST_DAY_KM. */
export function mostWalkingDaysFor(stretch: TripStretch): number {
  return Math.max(1, Math.floor(stretchLengthKm(stretch) / SHORTEST_DAY_KM + 1e-9));
}

export function walkingDaysOf(days: TripDay[]): TripDay[] {
  return days.filter((day) => !day.rest);
}

/** The nights followed by a rest day (1 for the first night). */
export function restNightsOf(days: TripDay[]): number[] {
  const nights: number[] = [];
  let night = 0;
  for (const day of days) {
    if (day.rest) nights.push(night);
    else night += 1;
  }
  return nights;
}

/** Walking days ending at these km marks (in walking order), with rest days after the given nights. */
export function daysFrom(endKms: number[], restNights: number[]): TripDay[] {
  return endKms.flatMap((endKm, index) => {
    const night = index + 1;
    const isLast = night === endKms.length;
    return !isLast && restNights.includes(night) ? [{ endKm }, { endKm, rest: true as const }] : [{ endKm }];
  });
}

/** `count` walking days of equal distance from `startWalkedKm` to the end of the stretch. */
function evenEndKms(stretch: TripStretch, startWalkedKm: number, count: number): number[] {
  const dayKm = (stretchLengthKm(stretch) - startWalkedKm) / count;
  return Array.from({ length: count }, (_, index) =>
    index === count - 1 ? endKmOf(stretch) : kmAfter(stretch, startWalkedKm + dayKm * (index + 1)),
  );
}

/** The stretch in this many walking days of equal distance, keeping rest days after nights that still exist. */
export function evenDays(stretch: TripStretch, walkingDays: number, restNights: number[] = []): TripDay[] {
  const count = Math.min(MOST_WALKING_DAYS, Math.max(1, Math.round(walkingDays)));
  return daysFrom(evenEndKms(stretch, 0, count), restNights);
}

/** How many walking days it takes at about `kmPerDay` a day: at least one, and none longer than that. */
export function walkingDaysAt(stretch: TripStretch, kmPerDay: number): number {
  return Math.max(1, Math.ceil(stretchLengthKm(stretch) / kmPerDay - 1e-9));
}

/** The same plan in a different number of walking days, split evenly, keeping its rest days where they still fit. */
export function withWalkingDayCount(stretch: TripStretch, days: TripDay[], walkingDays: number): TripDay[] {
  return evenDays(stretch, walkingDays, restNightsOf(days));
}

/** How far along the stretch a walking day starts, given every walking day's end. */
function walkedKmAtStartOf(stretch: TripStretch, endKms: number[], walkingDayNumber: number): number {
  return walkingDayNumber === 1 ? 0 : walkedKmAt(stretch, endKms[walkingDayNumber - 2]);
}

/** The furthest along the stretch a walking day can end, leaving the shortest day for each day after it. */
function latestWalkedKmAtEndOf(stretch: TripStretch, endKms: number[], walkingDayNumber: number): number {
  const daysAfter = endKms.length - walkingDayNumber;
  return stretchLengthKm(stretch) - SHORTEST_DAY_KM * daysAfter;
}

/** The longest a walking day can be: up to the end of the stretch, less the shortest day for each day after it. */
export function longestDayKm(stretch: TripStretch, days: TripDay[], walkingDayNumber: number): number {
  const endKms = walkingDaysOf(days).map((day) => day.endKm);
  return (
    latestWalkedKmAtEndOf(stretch, endKms, walkingDayNumber) - walkedKmAtStartOf(stretch, endKms, walkingDayNumber)
  );
}

/**
 * Ends one walking day at a different point, keeping the same number of days: the days after it are re-split
 * evenly over what's left, and the days before it don't change.
 */
export function withDayEnd(stretch: TripStretch, days: TripDay[], walkingDayNumber: number, endKm: number): TripDay[] {
  const endKms = walkingDaysOf(days).map((day) => day.endKm);
  const index = walkingDayNumber - 1;
  if (index < 0 || index >= endKms.length - 1) return days;
  const startWalkedKm = walkedKmAtStartOf(stretch, endKms, walkingDayNumber);
  const daysAfter = endKms.length - index - 1;
  const latestWalkedKm = latestWalkedKmAtEndOf(stretch, endKms, walkingDayNumber);
  const walkedKm = Math.min(latestWalkedKm, Math.max(startWalkedKm + SHORTEST_DAY_KM, walkedKmAt(stretch, endKm)));
  const later = evenEndKms(stretch, walkedKm, daysAfter);
  return daysFrom([...endKms.slice(0, index), kmAfter(stretch, walkedKm), ...later], restNightsOf(days));
}

/** Sets one walking day's distance, to the nearest DAY_DISTANCE_STEP_KM, which moves its end (see withDayEnd). */
export function withDayDistance(
  stretch: TripStretch,
  days: TripDay[],
  walkingDayNumber: number,
  distanceKm: number,
): TripDay[] {
  const endKms = walkingDaysOf(days).map((day) => day.endKm);
  const startWalkedKm = walkedKmAtStartOf(stretch, endKms, walkingDayNumber);
  const steppedKm = Math.round(distanceKm / DAY_DISTANCE_STEP_KM) * DAY_DISTANCE_STEP_KM;
  return withDayEnd(stretch, days, walkingDayNumber, kmAfter(stretch, startWalkedKm + steppedKm));
}

/** Adds a rest day after a night, or takes it away. There's no rest day after the last day's walk. */
export function withRestToggled(days: TripDay[], night: number): TripDay[] {
  const endKms = walkingDaysOf(days).map((day) => day.endKm);
  const restNights = restNightsOf(days);
  const toggled = restNights.includes(night)
    ? restNights.filter((restNight) => restNight !== night)
    : [...restNights, night];
  return daysFrom(endKms, toggled);
}

/**
 * Each day's stretch from the plan alone, without reading the profile: where it starts and ends, and how far that
 * is along the route. A saved plan's page is drawn from this on the server, where reading a long route's whole
 * profile would take too long; the browser adds each day's effort (dayStatsOf) once the profile arrives.
 */
export function dayOutlinesOf(inputs: TripInputs): DayOutline[] {
  const walkingDays = walkingDaysOf(inputs.days).length;
  let fromKm = startKmOf(inputs);
  let night = 0;
  return inputs.days.map((day, index): DayOutline => {
    const dayNumber = index + 1;
    if (day.rest) return { kind: "rest", dayNumber, afterNight: night, atKm: day.endKm };
    night += 1;
    const outline: WalkingDayOutline = {
      kind: "walk",
      dayNumber,
      walkingDayNumber: night,
      fromKm,
      toKm: day.endKm,
      distanceM: Math.round(Math.abs(day.endKm - fromKm) * 1000),
      isLastDay: night === walkingDays,
    };
    fromKm = day.endKm;
    return outline;
  });
}

/**
 * The plan's outline with each walking day's effort added from its stats (both from the same plan), keeping the
 * outline's stretch and distance so nothing already shown changes once the profile arrives.
 */
export function outlinesWithEffort(outlines: DayOutline[], stats: DayStats[]): DayOutline[] {
  return outlines.map((outline, index) => {
    const day = stats[index];
    if (outline.kind !== "walk" || day.kind !== "walk") return outline;
    return { ...outline, ascentM: day.ascentM, descentM: day.descentM, walkingSeconds: day.walkingSeconds };
  });
}

/** Each day's stretch and how hard it is: distance, climb (3 m rule) and walking time (Tobler, walking direction). */
export function dayStatsOf(profile: ElevationProfile, inputs: TripInputs): DayStats[] {
  const track = tripTrack(profile, inputs);
  const walkingDays = walkingDaysOf(inputs.days).length;
  let startM = 0;
  let night = 0;
  return inputs.days.map((day, index): DayStats => {
    const dayNumber = index + 1;
    if (day.rest) return { kind: "rest", dayNumber, afterNight: night, atKm: day.endKm };
    night += 1;
    const endM = Math.min(track.lengthM, Math.max(startM, track.alongMOfRouteKm(day.endKm)));
    const stats: DayStats = {
      kind: "walk",
      dayNumber,
      walkingDayNumber: night,
      fromKm: track.routeKmAt(startM),
      toKm: track.routeKmAt(endM),
      distanceM: Math.round(endM - startM),
      ...climbBetween(track, startM, endM),
      walkingSeconds: Math.round(secondsAt(track, endM) - secondsAt(track, startM)),
      isLastDay: night === walkingDays,
    };
    startM = endM;
    return stats;
  });
}

/** The route km of each night's stop (1 for the first night). The last day's end isn't a night. */
export function nightKmsOf(days: TripDay[]): number[] {
  return walkingDaysOf(days)
    .slice(0, -1)
    .map((day) => day.endKm);
}

export interface StarredByNight {
  /** Starred places near each night's stop, by night number, in km order. */
  byNight: Map<number, StarredPlace[]>;
  /** Starred places no night's stop is near any more (after the days changed), so they're never lost. */
  other: StarredPlace[];
}

/** Puts each starred place under the night whose stop it's within NEAR_POINT_WINDOW_M of (the nearest, if several). */
export function starredByNight(days: TripDay[], starred: StarredPlace[]): StarredByNight {
  const nightKms = nightKmsOf(days);
  const byNight = new Map<number, StarredPlace[]>();
  const other: StarredPlace[] = [];
  for (const place of starred.toSorted((a, b) => a.kmAlongRoute - b.kmAlongRoute)) {
    const nearest = nightKms
      .map((km, index) => ({ night: index + 1, offM: Math.abs(km - place.kmAlongRoute) * 1000 }))
      .filter(({ offM }) => offM <= NEAR_POINT_WINDOW_M)
      .toSorted((a, b) => a.offM - b.offM)[0];
    if (nearest) byNight.set(nearest.night, [...(byNight.get(nearest.night) ?? []), place]);
    else other.push(place);
  }
  return { byNight, other };
}

/** A place's snapshot for starring. */
export function starredPlaceFrom(place: PlaceAlongRoute): StarredPlace {
  return {
    id: place.id,
    name: place.name,
    unnamedLabel: place.unnamedLabel,
    category: place.category,
    lat: place.lat,
    lon: place.lon,
    kmAlongRoute: place.kmAlongRoute,
    distanceOffRouteM: place.distanceOffRouteM,
    website: place.website,
    phone: place.attributes.phone ?? place.attributes["contact:phone"] ?? null,
    osmUrl: place.osmUrl,
  };
}

/** A starred place's snapshot as the map and places lists see places. */
export function placeFromStarred(place: StarredPlace): PlaceAlongRoute {
  return { ...place, attributes: place.phone ? { phone: place.phone } : {} };
}
