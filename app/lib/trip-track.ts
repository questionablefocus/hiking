import { climbOver, type ElevationProfile, segmentWalkingSeconds } from "./walking-time";

/**
 * A stretch of a route as it's walked: profile samples in walking order, with the distance walked and the walking
 * time (Tobler, in the walking direction) at each. Shared by the trip planner and anything measuring days.
 */

export type Direction = "forward" | "reverse";

/** The stretch of the route to walk, in route km from its official start: `fromKm` < `toKm` whatever the direction. */
export interface TripStretch {
  direction: Direction;
  fromKm: number;
  toKm: number;
}

/** The stretch being walked, as profile samples in walking order. */
export interface TripTrack {
  /** Metres walked from the trip's start, at each sample. */
  alongM: number[];
  elevations: number[];
  /** Walking seconds from the trip's start, at each sample. */
  seconds: number[];
  lengthM: number;
  routeKmAt: (alongM: number) => number;
  alongMOfRouteKm: (km: number) => number;
}

export function tripTrack(profile: ElevationProfile, { direction, fromKm, toKm }: TripStretch): TripTrack {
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

export function secondsAt(track: TripTrack, alongM: number): number {
  return interpolate(track.alongM, track.seconds, alongM);
}

export function alongMAfterSeconds(track: TripTrack, seconds: number): number {
  return seconds >= track.seconds.at(-1)! ? track.lengthM : interpolate(track.seconds, track.alongM, seconds);
}

/** Climb between two points, never counting the jump across a gap or ferry (where distance doesn't move). */
export function climbBetween(track: TripTrack, fromM: number, toM: number) {
  let ascentM = 0;
  let descentM = 0;
  let pieceHeights: number[] = [];
  const addPiece = () => {
    const climb = climbOver(pieceHeights);
    ascentM += climb.ascentM;
    descentM += climb.descentM;
    pieceHeights = [];
  };
  // Start where the stretch starts, so measuring every day of a long trip doesn't rescan the track from the start.
  const firstIndex = track.alongM[0] >= fromM ? 0 : lastIndexAtMost(track.alongM, fromM);
  for (let index = firstIndex; index < track.alongM.length && track.alongM[index] <= toM; index++) {
    if (track.alongM[index] < fromM) continue;
    if (pieceHeights.length > 0 && track.alongM[index] === track.alongM[index - 1]) addPiece();
    pieceHeights.push(track.elevations[index]);
  }
  if (pieceHeights.length > 0) addPiece();
  return { ascentM: Math.round(ascentM), descentM: Math.round(descentM) };
}
