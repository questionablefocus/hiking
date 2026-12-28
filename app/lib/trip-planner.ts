import type { PlaceAlongRoute, PlaceCategory } from "./place-data";
import { climbOver, type ElevationProfile, recommendedDays, segmentWalkingSeconds } from "./walking-time";

/**
 * The multi-day planner (PLAN A4): splits a stretch of a route into days, ending each day at a suitable place to
 * stay near a target distance or walking time. Pure and deterministic, so the browser can re-plan as people adjust
 * things and the server can render a saved plan from its inputs.
 */

export type Direction = "forward" | "reverse";

/** How far to walk in a day: a distance, or a walking time (Tobler, without breaks). */
export type DayTarget = { kind: "distance"; km: number } | { kind: "time"; hours: number };

/** How the whole trip is paced: in a number of days of about equal walking time, or with a target for every day. */
export type TripPace = { kind: "days"; days: number } | DayTarget;

export type OvernightPreference = "any" | "campsites" | "indoor";

export interface OvernightRules {
  preference: OvernightPreference;
  /** Every Nth night has to be indoors, where there's anywhere indoors to stay. Null for no such rule. */
  indoorEveryNthNight: number | null;
  /** Places further than this from the route aren't considered for the night. */
  maxOffRouteM: number;
}

/** Where someone has chosen to end a walking day: at a particular place, or around a point on the route. */
export type DayEndChoice = { kind: "place"; placeId: string } | { kind: "km"; km: number };

export interface TripInputs {
  direction: Direction;
  /** The stretch of the route to walk, in route km from its official start: `fromKm` < `toKm` whatever the direction. */
  fromKm: number;
  toKm: number;
  pace: TripPace;
  /** Targets for particular walking days (1 for the first), overriding the pace. */
  dayTargets: Record<number, DayTarget>;
  /** A rest day follows each of these nights (1 for the first night). */
  restAfterNights: number[];
  rules: OvernightRules;
  /** Where particular walking days end, overriding the planner's choice. */
  dayEnds: Record<number, DayEndChoice>;
}

/** What's kept about a place, so a plan still reads right if the place later changes or disappears (PLAN 1.7). */
export interface PlaceSnapshot {
  id: string;
  name: string | null;
  category: PlaceCategory;
  lat: number;
  lon: number;
}

/** A place near a day's walk, and where it is along the route. */
export interface PlaceOnTrip {
  place: PlaceSnapshot;
  website: string | null;
  osmUrl: string;
  /** Route km of the nearest point of the route. */
  km: number;
  distanceOffRouteM: number;
}

export interface StopsOnTheWay {
  water: PlaceOnTrip[];
  resupply: PlaceOnTrip[];
  food: PlaceOnTrip[];
  transport: PlaceOnTrip[];
}

export interface WalkingDay {
  kind: "walk";
  /** Day of the trip, counting rest days. */
  dayNumber: number;
  /** Day of walking, not counting rest days. Day targets and day ends are keyed by this. */
  walkingDayNumber: number;
  /** Route km where the day starts and ends, in walking order (so `fromKm` > `toKm` when walking in reverse). */
  fromKm: number;
  toKm: number;
  distanceM: number;
  ascentM: number;
  descentM: number;
  walkingSeconds: number;
  /** Where the night is spent. Null on the last day, and when there's nowhere suitable near the day's end. */
  overnight: PlaceOnTrip | null;
  /** Other places near the day's end that could be chosen instead, best first. */
  alternatives: PlaceOnTrip[];
  noAccommodationNearby: boolean;
  /** This night should have been indoors, but there was nowhere indoors near the day's end. */
  indoorNightNotMet: boolean;
  isLastDay: boolean;
  stops: StopsOnTheWay;
}

export interface RestDay {
  kind: "rest";
  dayNumber: number;
  /** The night it follows (1 for the first), as listed in `restAfterNights`. */
  afterNight: number;
  /** Where the rest day is spent: the previous night's place. */
  overnight: PlaceOnTrip | null;
}

export type TripDay = WalkingDay | RestDay;

export interface TripPlan {
  days: TripDay[];
  distanceM: number;
  walkingSeconds: number;
}

const INDOOR_CATEGORIES: ReadonlySet<PlaceCategory> = new Set(["bothy", "hut", "hostel", "guesthouse", "hotel"]);
const OVERNIGHT_CATEGORIES: ReadonlySet<PlaceCategory> = new Set([...INDOOR_CATEGORIES, "campsite"]);
const STOP_KIND_BY_CATEGORY: Partial<Record<PlaceCategory, keyof StopsOnTheWay>> = {
  water: "water",
  shop: "resupply",
  pub: "food",
  cafe: "food",
  station: "transport",
};

export const DEFAULT_OVERNIGHT_RULES: OvernightRules = {
  preference: "any",
  indoorEveryNthNight: null,
  maxOffRouteM: 2000,
};

/**
 * A day's end is looked for within this share of the day's target distance either side of the target, and if
 * there's nowhere to stay in that window, within the wider one.
 */
const WINDOW_SHARES_OF_DAY = [0.2, 0.4];
/** ...but never closer than this. */
const SMALLEST_WINDOW_M = 2000;
/** A day never ends before this share of its target, so a nearby place can't make a very short day. */
const SHORTEST_DAY_SHARE = 0.5;
/** A last day shorter than this share of a day's target is joined onto the day before. */
const SHORTEST_LAST_DAY_SHARE = 0.2;
const MOST_ALTERNATIVES = 8;
/** Water, shops and pubs only count as "on the way" this close to the route. */
const STOPS_MAX_OFF_ROUTE_M = 1000;
const MOST_DAYS = 200;

/** The stretch being walked, as profile samples in walking order. */
interface TripTrack {
  /** Metres walked from the trip's start, at each sample. */
  alongM: number[];
  elevations: number[];
  /** Walking seconds from the trip's start, at each sample. */
  seconds: number[];
  lengthM: number;
  routeKmAt: (alongM: number) => number;
  alongMOfRouteKm: (km: number) => number;
}

function tripTrack(profile: ElevationProfile, { direction, fromKm, toKm }: TripInputs): TripTrack {
  const fromM = fromKm * 1000;
  const toM = toKm * 1000;
  const indexes = profile.distances_m.flatMap((distanceM, index) =>
    distanceM >= fromM && distanceM <= toM ? [index] : [],
  );
  if (direction === "reverse") indexes.reverse();
  const alongM = indexes.map((index) =>
    direction === "forward" ? profile.distances_m[index] - fromM : toM - profile.distances_m[index],
  );
  const elevations = indexes.map((index) => profile.elevations_m[index]);
  const seconds = [0];
  for (let index = 1; index < indexes.length; index++) {
    seconds.push(
      seconds[index - 1] +
        segmentWalkingSeconds(alongM[index] - alongM[index - 1], elevations[index] - elevations[index - 1]),
    );
  }
  return {
    alongM,
    elevations,
    seconds,
    lengthM: alongM.at(-1) ?? 0,
    routeKmAt: (along) => (direction === "forward" ? fromM + along : toM - along) / 1000,
    alongMOfRouteKm: (km) => (direction === "forward" ? km * 1000 - fromM : toM - km * 1000),
  };
}

/** The last index whose value is at most `target` (values never decrease). */
function lastIndexAtMost(values: number[], target: number): number {
  let low = 0;
  let high = values.length - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (values[middle] <= target) low = middle;
    else high = middle - 1;
  }
  return low;
}

/** Linear interpolation of `outputs` at `input` along `inputs` (which never decrease). */
function interpolate(inputs: number[], outputs: number[], input: number): number {
  const index = lastIndexAtMost(inputs, input);
  if (index >= inputs.length - 1) return outputs[inputs.length - 1];
  const span = inputs[index + 1] - inputs[index];
  const fraction = span > 0 ? (input - inputs[index]) / span : 0;
  return outputs[index] + fraction * (outputs[index + 1] - outputs[index]);
}

function secondsAt(track: TripTrack, alongM: number): number {
  return interpolate(track.alongM, track.seconds, alongM);
}

function alongMAfterSeconds(track: TripTrack, seconds: number): number {
  return seconds >= track.seconds.at(-1)! ? track.lengthM : interpolate(track.seconds, track.alongM, seconds);
}

/** Climb between two points, never counting the jump across a gap or ferry (where distance doesn't move). */
function climbBetween(track: TripTrack, fromM: number, toM: number) {
  let ascentM = 0;
  let descentM = 0;
  let pieceHeights: number[] = [];
  const addPiece = () => {
    const climb = climbOver(pieceHeights);
    ascentM += climb.ascentM;
    descentM += climb.descentM;
    pieceHeights = [];
  };
  for (let index = 0; index < track.alongM.length; index++) {
    if (track.alongM[index] < fromM || track.alongM[index] > toM) continue;
    if (pieceHeights.length > 0 && track.alongM[index] === track.alongM[index - 1]) addPiece();
    pieceHeights.push(track.elevations[index]);
  }
  if (pieceHeights.length > 0) addPiece();
  return { ascentM: Math.round(ascentM), descentM: Math.round(descentM) };
}

/** Walking seconds per day when the trip is paced as a number of days. */
function secondsPerDay(track: TripTrack, pace: TripPace): number | null {
  return pace.kind === "days" ? track.seconds.at(-1)! / Math.max(1, pace.days) : null;
}

/** Where a day starting at `startM` would end if it walked exactly its target. */
function targetEndM(track: TripTrack, startM: number, target: DayTarget | { kind: "seconds"; seconds: number }) {
  if (target.kind === "distance") return startM + target.km * 1000;
  const seconds = target.kind === "time" ? target.hours * 3600 : target.seconds;
  return alongMAfterSeconds(track, secondsAt(track, startM) + seconds);
}

interface TripPlace {
  onTrip: PlaceOnTrip;
  alongM: number;
}

function placeOnTrip(place: PlaceAlongRoute, track: TripTrack): TripPlace {
  const km = place.kmAlongRoute;
  return {
    alongM: track.alongMOfRouteKm(km),
    onTrip: {
      place: { id: place.id, name: place.name, category: place.category, lat: place.lat, lon: place.lon },
      website: place.website,
      osmUrl: place.osmUrl,
      km,
      distanceOffRouteM: place.distanceOffRouteM,
    },
  };
}

function isIndoor(place: TripPlace): boolean {
  return INDOOR_CATEGORIES.has(place.onTrip.place.category);
}

/** Lower is better: near the target, near the route, and the kind of place the rules prefer. */
function overnightScore(place: TripPlace, targetM: number, windowM: number, rules: OvernightRules): number {
  const offTarget = Math.abs(place.alongM - targetM) / windowM;
  const offRoute = (0.5 * place.onTrip.distanceOffRouteM) / rules.maxOffRouteM;
  const category = place.onTrip.place.category;
  const isPreferred =
    rules.preference === "any" ||
    (rules.preference === "campsites" && category === "campsite") ||
    (rules.preference === "indoor" && INDOOR_CATEGORIES.has(category));
  return offTarget + offRoute + (isPreferred ? 0 : 0.6);
}

interface OvernightChoice {
  endM: number;
  overnight: TripPlace | null;
  alternatives: TripPlace[];
  indoorNightNotMet: boolean;
}

/** The places to stay in a window either side of the target (never making the day very short). */
function placesInWindow(places: TripPlace[], startM: number, targetM: number, windowM: number): TripPlace[] {
  const earliestM = startM + SHORTEST_DAY_SHARE * (targetM - startM);
  return places.filter(
    (place) => place.alongM >= Math.max(earliestM, targetM - windowM) && place.alongM <= targetM + windowM,
  );
}

/**
 * Picks where to spend the night: the best-scoring place to stay near the target, looking further afield only
 * when there's nowhere close.
 */
function chooseOvernight(
  places: TripPlace[],
  startM: number,
  targetM: number,
  needsIndoor: boolean,
  rules: OvernightRules,
): OvernightChoice {
  const windows = WINDOW_SHARES_OF_DAY.map((share) => Math.max(SMALLEST_WINDOW_M, share * (targetM - startM)));
  const windowM = windows.find((window) => placesInWindow(places, startM, targetM, window).length > 0) ?? windows[0];
  const inWindow = placesInWindow(places, startM, targetM, windowM);
  const indoorInWindow = inWindow.filter(isIndoor);
  const candidates = needsIndoor && indoorInWindow.length > 0 ? indoorInWindow : inWindow;
  const ranked = candidates.toSorted(
    (a, b) => overnightScore(a, targetM, windowM, rules) - overnightScore(b, targetM, windowM, rules),
  );
  const [best, ...alternatives] = ranked;
  return {
    endM: best ? best.alongM : targetM,
    overnight: best ?? null,
    alternatives: alternatives.slice(0, MOST_ALTERNATIVES),
    indoorNightNotMet: needsIndoor && indoorInWindow.length === 0,
  };
}

function stopsBetween(places: TripPlace[], fromM: number, toM: number): StopsOnTheWay {
  const stops: StopsOnTheWay = { water: [], resupply: [], food: [], transport: [] };
  for (const place of places) {
    const kind = STOP_KIND_BY_CATEGORY[place.onTrip.place.category];
    const isOnTheWay = place.onTrip.distanceOffRouteM <= STOPS_MAX_OFF_ROUTE_M;
    if (kind && isOnTheWay && place.alongM >= fromM && place.alongM <= toM) stops[kind].push(place.onTrip);
  }
  return stops;
}

/** Ends a day where it was chosen, or where the planner finds the best place near its target. */
function endOfDay(
  inputs: TripInputs,
  track: TripTrack,
  overnightPlaces: TripPlace[],
  startM: number,
  targetM: number,
  walkingDayNumber: number,
): OvernightChoice & { isLastDay: boolean } {
  const choice = inputs.dayEnds[walkingDayNumber];
  const chosenPlace =
    choice?.kind === "place" ? overnightPlaces.find((place) => place.onTrip.place.id === choice.placeId) : undefined;
  if (chosenPlace && chosenPlace.alongM > startM && chosenPlace.alongM < track.lengthM) {
    const others = chooseOvernight(overnightPlaces, startM, chosenPlace.alongM, false, inputs.rules);
    const alternatives = others.alternatives.filter((place) => place !== chosenPlace);
    if (others.overnight && others.overnight !== chosenPlace) alternatives.unshift(others.overnight);
    return {
      endM: chosenPlace.alongM,
      overnight: chosenPlace,
      alternatives,
      indoorNightNotMet: false,
      isLastDay: false,
    };
  }

  const aimM = choice?.kind === "km" ? track.alongMOfRouteKm(choice.km) : targetM;
  const dayLengthM = targetM - startM;
  if (aimM >= track.lengthM - SHORTEST_LAST_DAY_SHARE * dayLengthM) {
    return { endM: track.lengthM, overnight: null, alternatives: [], indoorNightNotMet: false, isLastDay: true };
  }
  // Walking day N ends with night N: rest days stay put, so they don't count as nights for the indoor rule.
  const { indoorEveryNthNight } = inputs.rules;
  const needsIndoor = indoorEveryNthNight !== null && walkingDayNumber % indoorEveryNthNight === 0;
  return {
    ...chooseOvernight(overnightPlaces, startM, Math.max(aimM, startM + 1), needsIndoor, inputs.rules),
    isLastDay: false,
  };
}

/** The default inputs for walking a whole route: forwards, in its recommended number of days, no rest days. */
export function defaultTripInputs(
  profile: ElevationProfile,
  routeLengthKm: number,
  walkingSeconds: number,
): TripInputs {
  return {
    direction: "forward",
    fromKm: 0,
    toKm: Math.max(routeLengthKm, (profile.distances_m.at(-1) ?? 0) / 1000),
    pace: { kind: "days", days: recommendedDays(walkingSeconds) },
    dayTargets: {},
    restAfterNights: [],
    rules: DEFAULT_OVERNIGHT_RULES,
    dayEnds: {},
  };
}

/**
 * Plans a trip day by day. Each day walks towards its target (the pace, or that day's own target), then ends at the
 * best place to stay within a window around it, scored by closeness, distance off the route and the rules. Where
 * there's nowhere, the day ends at the target and says so. A chosen day end, a day's own target or a rest day only
 * moves the days after it.
 */
export function planTrip(profile: ElevationProfile, places: PlaceAlongRoute[], inputs: TripInputs): TripPlan {
  const track = tripTrack(profile, inputs);
  const nearbyPlaces = places
    .filter((place) => place.distanceOffRouteM <= inputs.rules.maxOffRouteM)
    .map((place) => placeOnTrip(place, track))
    .filter((place) => place.alongM > 0 && place.alongM < track.lengthM)
    .toSorted((a, b) => a.alongM - b.alongM);
  const overnightPlaces = nearbyPlaces.filter((place) => OVERNIGHT_CATEGORIES.has(place.onTrip.place.category));
  const paceSeconds = secondsPerDay(track, inputs.pace);
  const paceTarget = inputs.pace.kind === "days" ? { kind: "seconds" as const, seconds: paceSeconds! } : inputs.pace;

  const days: TripDay[] = [];
  let startM = 0;
  for (let walkingDayNumber = 1; startM < track.lengthM && walkingDayNumber <= MOST_DAYS; walkingDayNumber++) {
    const targetM = targetEndM(track, startM, inputs.dayTargets[walkingDayNumber] ?? paceTarget);
    const end = endOfDay(inputs, track, overnightPlaces, startM, targetM, walkingDayNumber);
    const endM = Math.min(track.lengthM, Math.max(end.endM, startM + 1));
    days.push({
      kind: "walk",
      dayNumber: days.length + 1,
      walkingDayNumber,
      fromKm: track.routeKmAt(startM),
      toKm: track.routeKmAt(endM),
      distanceM: Math.round(endM - startM),
      ...climbBetween(track, startM, endM),
      walkingSeconds: Math.round(secondsAt(track, endM) - secondsAt(track, startM)),
      overnight: end.overnight?.onTrip ?? null,
      alternatives: end.alternatives.map((place) => place.onTrip),
      noAccommodationNearby: !end.isLastDay && end.overnight === null,
      indoorNightNotMet: end.indoorNightNotMet,
      isLastDay: end.isLastDay || endM >= track.lengthM,
      stops: stopsBetween(nearbyPlaces, startM, endM),
    });
    if (!end.isLastDay && inputs.restAfterNights.includes(walkingDayNumber)) {
      days.push({
        kind: "rest",
        dayNumber: days.length + 1,
        afterNight: walkingDayNumber,
        overnight: end.overnight?.onTrip ?? null,
      });
    }
    startM = endM;
  }

  return { days, distanceM: Math.round(track.lengthM), walkingSeconds: Math.round(track.seconds.at(-1) ?? 0) };
}
