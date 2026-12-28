/**
 * Walking time and climb along a route's elevation profile (PLAN 1.4 and 1.8).
 * The profile format is documented in data-spike/output/seed/README.md.
 */

export interface ElevationProfile {
  /** Metres from the start, one per sample. Never decreases; a piece's first sample repeats the previous distance. */
  distances_m: number[];
  /** Unsmoothed height in metres at each sample. */
  elevations_m: number[];
  /** Sample indexes where a new walkable piece starts, after a gap in the data or a ferry. */
  piece_starts: number[];
}

export type WalkingPace = "relaxed" | "average" | "fast";

/** Each pace scales Tobler's walking speed. Average is Tobler's function as published. */
export const WALKING_PACES: Record<WalkingPace, { label: string; speedFactor: number }> = {
  relaxed: { label: "Relaxed", speedFactor: 0.8 },
  average: { label: "Average", speedFactor: 1 },
  fast: { label: "Fast", speedFactor: 1.2 },
};

export const DEFAULT_WALKING_PACE: WalkingPace = "average";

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

/**
 * Walking time in seconds, at the given pace, for the whole route or a stretch of it.
 * Tobler's function is applied to each 25 m segment between samples. Gaps between pieces take no time.
 */
export function estimateWalkingSeconds(
  profile: ElevationProfile,
  pace: WalkingPace = DEFAULT_WALKING_PACE,
  stretch: ProfileStretch = {},
): number {
  const { first, last } = sampleIndexesOf(profile, stretch);
  const { distances_m: distances, elevations_m: elevations } = profile;
  let hours = 0;
  for (let index = first + 1; index <= last; index++) {
    const runM = distances[index] - distances[index - 1];
    if (runM <= 0) continue;
    const slope = (elevations[index] - elevations[index - 1]) / runM;
    hours += runM / 1000 / toblerSpeedKmh(slope);
  }
  return walkingSecondsAtPace(hours * 3600, pace);
}

/** Converts a walking time worked out at average pace to another pace. */
export function walkingSecondsAtPace(averagePaceSeconds: number, pace: WalkingPace): number {
  return averagePaceSeconds / WALKING_PACES[pace].speedFactor;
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
