/**
 * Walking time and climb along a route's elevation profile (PLAN 1.4 and 1.8).
 * The profile format is documented in fixtures/seed/routes/README.md.
 */

export interface ElevationProfile {
  /** Metres from the start, one per sample. Never decreases; a piece's first sample repeats the previous distance. */
  distances_m: number[];
  /** Unsmoothed height in metres at each sample. */
  elevations_m: number[];
  /** Sample indexes where a new walkable piece starts, after a gap in the data or a ferry. */
  piece_starts: number[];
}

/**
 * Hours of walking (not counting breaks) a day that recommended days are planned around. Calibrated on the South
 * Downs Way: about 36 hours of walking by Tobler's function, which the project's owner walked in 7 days.
 */
export const DAILY_WALKING_HOURS = 5.5;

const SECONDS_PER_HOUR = 3600;

/** A rise or fall only counts as climb once it reaches this far from the last counted high or low point. */
const CLIMB_THRESHOLD_M = 3;

/** Tobler's hiking function: walking speed in km/h on a slope given as rise over run. */
function toblerSpeedKmh(slope: number): number {
  return 6 * Math.exp(-3.5 * Math.abs(slope + 0.05));
}

/** A stretch of the profile, by sample index. Defaults to the whole route. */
export interface ProfileStretch {
  startIndex?: number;
  endIndex?: number;
}

function sampleIndexesOf(profile: ElevationProfile, { startIndex = 0, endIndex }: ProfileStretch) {
  const lastIndex = profile.distances_m.length - 1;
  return { first: Math.max(0, startIndex), last: Math.min(lastIndex, endIndex ?? lastIndex) };
}

/** Seconds to walk `runM` metres while rising `riseM` metres (negative for downhill), by Tobler's function. */
export function segmentWalkingSeconds(runM: number, riseM: number): number {
  if (runM <= 0) return 0;
  return (runM / 1000 / toblerSpeedKmh(riseM / runM)) * SECONDS_PER_HOUR;
}

/**
 * Walking time in seconds, at Tobler's standard pace, for the whole route or a stretch of it.
 * Tobler's function is applied to each 25 m segment between samples. Gaps between pieces take no time.
 */
export function estimateWalkingSeconds(profile: ElevationProfile, stretch: ProfileStretch = {}): number {
  const { first, last } = sampleIndexesOf(profile, stretch);
  const { distances_m: distances, elevations_m: elevations } = profile;
  let seconds = 0;
  for (let index = first + 1; index <= last; index++) {
    seconds += segmentWalkingSeconds(
      distances[index] - distances[index - 1],
      elevations[index] - elevations[index - 1],
    );
  }
  return seconds;
}

/** How many days to walk a route in, at no more than the daily walking budget. At least one. */
export function recommendedDays(walkingSeconds: number): number {
  return Math.max(1, Math.ceil(walkingSeconds / SECONDS_PER_HOUR / DAILY_WALKING_HOURS));
}

/** Whether a route takes more than one day's walking. */
export function isMultiDay(walkingSeconds: number): boolean {
  return recommendedDays(walkingSeconds) > 1;
}

/**
 * Routes needing more walking days than this at the daily walking budget are thru-hikes (the US long trails), shown
 * in months: walked at a thru-hiker's pace, with rest days.
 */
const THRU_HIKE_FROM_DAYS = 40;
/**
 * A thru-hiker's walking hours a day, with a rest day after every WALKING_DAYS_PER_REST_DAY: calibrated so the
 * Pacific Crest Trail comes out at about 5 months, as most thru-hikers take (data-spike/d6/FINDINGS.md §5.2).
 */
const THRU_HIKE_WALKING_HOURS = 7.5;
const WALKING_DAYS_PER_REST_DAY = 7;
const DAYS_PER_MONTH = 365.25 / 12;

export interface ThruHike {
  walkingDays: number;
  restDays: number;
  months: number;
}

/** Whether a route is a thru-hike: too long to plan around the daily walking budget. */
export function isThruHike(walkingSeconds: number): boolean {
  return recommendedDays(walkingSeconds) > THRU_HIKE_FROM_DAYS;
}

/**
 * How long a thru-hike takes. `timeFactor` is how much longer than Tobler's time the route takes a thru-hiker (the
 * routes import's thru_hike_time_factor: 1.25 for the Appalachian Trail's rocky tread, otherwise 1).
 */
export function thruHikeOf(walkingSeconds: number, timeFactor = 1): ThruHike {
  const walkingDays = Math.ceil((walkingSeconds * timeFactor) / SECONDS_PER_HOUR / THRU_HIKE_WALKING_HOURS);
  const restDays = Math.floor(walkingDays / WALKING_DAYS_PER_REST_DAY);
  return { walkingDays, restDays, months: (walkingDays + restDays) / DAYS_PER_MONTH };
}

/**
 * What walking a route takes: a thru-hike (in months), a multi-day walk (in days) or a day walk. Every place that
 * shows how long a route takes starts from this.
 */
export type WalkingEffort =
  | { kind: "thru-hike"; walkingSeconds: number; thruHike: ThruHike }
  | { kind: "multi-day"; walkingSeconds: number; days: number }
  | { kind: "day"; walkingSeconds: number };

export function walkingEffortOf(walkingSeconds: number, thruHikeTimeFactor = 1): WalkingEffort {
  if (isThruHike(walkingSeconds)) {
    return { kind: "thru-hike", walkingSeconds, thruHike: thruHikeOf(walkingSeconds, thruHikeTimeFactor) };
  }
  if (isMultiDay(walkingSeconds)) return { kind: "multi-day", walkingSeconds, days: recommendedDays(walkingSeconds) };
  return { kind: "day", walkingSeconds };
}

export interface Climb {
  ascentM: number;
  descentM: number;
}

/** Total climb over a run of heights, counting only rises and falls of at least the threshold. */
export function climbOver(elevations: number[], thresholdM = CLIMB_THRESHOLD_M): Climb {
  let ascentM = 0;
  let descentM = 0;
  let reference = elevations[0];
  for (const height of elevations.slice(1)) {
    const change = height - reference;
    if (change >= thresholdM) {
      ascentM += change;
      reference = height;
    } else if (change <= -thresholdM) {
      descentM -= change;
      reference = height;
    }
  }
  return { ascentM, descentM };
}

/**
 * Climb for the whole route or a stretch of it (for example one day's stage), with the same 3 m rule that
 * produced the route's ascent and descent. Climb is never counted across a gap between pieces.
 */
export function climbAlong(profile: ElevationProfile, stretch: ProfileStretch = {}): Climb {
  const { first, last } = sampleIndexesOf(profile, stretch);
  const pieceBoundaries = [first, ...profile.piece_starts.filter((start) => start > first && start <= last), last + 1];
  let ascentM = 0;
  let descentM = 0;
  for (let piece = 0; piece < pieceBoundaries.length - 1; piece++) {
    const pieceClimb = climbOver(profile.elevations_m.slice(pieceBoundaries[piece], pieceBoundaries[piece + 1]));
    ascentM += pieceClimb.ascentM;
    descentM += pieceClimb.descentM;
  }
  return { ascentM, descentM };
}
