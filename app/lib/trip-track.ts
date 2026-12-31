import { heightAt, interpolateAlong, lastIndexAtMost } from "./route-measure";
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
  const toM = Math.max(fromM, toKm * 1000);
  const routeDistances: number[] = [];
  const rawElevations: number[] = [];

  if (profile.distances_m.length > 0) {
    const lastProfileIndex = profile.distances_m.length - 1;
    const atOrBeforeFrom = lastIndexAtMost(profile.distances_m, fromM, 0, lastProfileIndex);
    const firstInside = profile.distances_m[atOrBeforeFrom] < fromM ? atOrBeforeFrom + 1 : atOrBeforeFrom;
    const lastInside = lastIndexAtMost(profile.distances_m, toM, 0, lastProfileIndex);

    // Anchor both ends at `fromM` and `toM` so `alongM[0]` is always 0 and short stretches between samples stay valid.
    const hasStartSample = firstInside <= lastInside && profile.distances_m[firstInside] === fromM;
    if (!hasStartSample) {
      routeDistances.push(fromM);
      rawElevations.push(heightAt(profile, fromM));
    }
    for (let index = firstInside; index <= lastInside; index++) {
      const distanceM = profile.distances_m[index];
      if (distanceM < fromM || distanceM > toM) continue;
      routeDistances.push(distanceM);
      rawElevations.push(profile.elevations_m[index]);
    }
    if (routeDistances.length === 0 || routeDistances[routeDistances.length - 1] < toM) {
      routeDistances.push(toM);
      rawElevations.push(heightAt(profile, toM));
    }
  } else {
    routeDistances.push(fromM);
    rawElevations.push(0);
    if (toM > fromM) {
      routeDistances.push(toM);
      rawElevations.push(0);
    }
  }

  if (direction === "reverse") {
    routeDistances.reverse();
    rawElevations.reverse();
  }

  const alongM = routeDistances.map((distanceM) => (direction === "forward" ? distanceM - fromM : toM - distanceM));
  const elevations = rawElevations;
  const seconds = [0];
  for (let index = 1; index < alongM.length; index++) {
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

export function secondsAt(track: TripTrack, alongM: number): number {
  return interpolateAlong(track.alongM, track.seconds, alongM);
}

/** Climb between two points, never counting the jump across a gap or ferry (where distance doesn't move). */
export function climbBetween(track: TripTrack, fromM: number, toM: number) {
  if (track.alongM.length === 0 || toM < fromM) return { ascentM: 0, descentM: 0 };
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
  const firstIndex = track.alongM[0] >= fromM ? 0 : lastIndexAtMost(track.alongM, fromM, 0, track.alongM.length - 1);
  for (let index = firstIndex; index < track.alongM.length && track.alongM[index] <= toM; index++) {
    if (track.alongM[index] < fromM) continue;
    if (pieceHeights.length > 0 && track.alongM[index] === track.alongM[index - 1]) addPiece();
    pieceHeights.push(track.elevations[index]);
  }
  if (pieceHeights.length > 0) addPiece();
  return { ascentM: Math.round(ascentM), descentM: Math.round(descentM) };
}
