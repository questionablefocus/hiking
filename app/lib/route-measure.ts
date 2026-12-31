import type { Position, RouteGeometry } from "./route-data";
import type { ElevationProfile } from "./walking-time";

/** Relating points on a route's simplified line to distances and heights on its elevation profile. */

const EARTH_RADIUS_M = 6_371_000;

function toRadians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

function metresBetween([lon1, lat1]: Position, [lon2, lat2]: Position): number {
  const deltaLat = toRadians(lat2 - lat1);
  const deltaLon = toRadians(lon2 - lon1);
  const a =
    Math.sin(deltaLat / 2) ** 2 + Math.cos(toRadians(lat1)) * Math.cos(toRadians(lat2)) * Math.sin(deltaLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(Math.min(1, a)));
}

/** Sample indexes of one piece of the profile: the first, and the last (inclusive). */
interface SampleRange {
  first: number;
  last: number;
}

function sampleRangeOfPiece(profile: ElevationProfile, pieceIndex: number): SampleRange {
  return {
    first: pieceIndex === 0 ? 0 : profile.piece_starts[pieceIndex - 1],
    last: (profile.piece_starts[pieceIndex] ?? profile.distances_m.length) - 1,
  };
}

/** The last index in `values[first..last]` whose value is at most `target` (values never decrease). */
export function lastIndexAtMost(values: number[], target: number, first: number, last: number): number {
  let low = first;
  let high = last;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (values[middle] <= target) low = middle;
    else high = middle - 1;
  }
  return low;
}

/** Linear interpolation of `outputs` at `target` along non-decreasing `inputs`, clamped to `[first, last]`. */
export function interpolateAlong(
  inputs: number[],
  outputs: number[],
  target: number,
  first = 0,
  last = inputs.length - 1,
): number {
  if (inputs.length === 0 || last < first) return 0;
  const index = lastIndexAtMost(inputs, target, first, last);
  if (index >= last) return outputs[last];
  const span = inputs[index + 1] - inputs[index];
  const fraction = span > 0 ? Math.min(1, Math.max(0, (target - inputs[index]) / span)) : 0;
  return outputs[index] + fraction * (outputs[index + 1] - outputs[index]);
}

/** Height at a distance along the profile, interpolated between samples, within one piece or the whole route. */
export function heightAt(
  profile: ElevationProfile,
  distanceM: number,
  range: SampleRange = { first: 0, last: profile.distances_m.length - 1 },
): number {
  return interpolateAlong(profile.distances_m, profile.elevations_m, distanceM, range.first, range.last);
}

/**
 * The profile distance of every point of the line, piece by piece. The simplified line is slightly shorter
 * than the profile's full-resolution line, so each point is placed by its share of its piece's length.
 * Null if the line and the profile don't have the same pieces.
 */
export function profileDistancesOfPoints(geometry: RouteGeometry, profile: ElevationProfile): number[][] | null {
  const pieces = geometry.geometry.coordinates;
  if (profile.piece_starts.length + 1 !== pieces.length) return null;
  return pieces.map((points, pieceIndex) => {
    const { first, last } = sampleRangeOfPiece(profile, pieceIndex);
    const pieceStartM = profile.distances_m[first];
    const pieceLengthM = profile.distances_m[last] - pieceStartM;
    const lengthsAlongLine = [0];
    for (let index = 1; index < points.length; index++) {
      lengthsAlongLine.push(lengthsAlongLine[index - 1] + metresBetween(points[index - 1], points[index]));
    }
    const lineLengthM = lengthsAlongLine[lengthsAlongLine.length - 1] || 1;
    return lengthsAlongLine.map((lengthM) => pieceStartM + (lengthM / lineLengthM) * pieceLengthM);
  });
}

/** Heights for every point of the line, piece by piece, or null if the line and profile don't match. */
export function heightsOfPoints(geometry: RouteGeometry, profile: ElevationProfile): number[][] | null {
  const distancesByPiece = profileDistancesOfPoints(geometry, profile);
  return (
    distancesByPiece?.map((distances, pieceIndex) =>
      distances.map((distanceM) => heightAt(profile, distanceM, sampleRangeOfPiece(profile, pieceIndex))),
    ) ?? null
  );
}

export interface RouteLocator {
  /** The point on the line at a distance along the route. */
  positionAt(distanceM: number): Position;
  /** The distance along the route of the point on the line nearest to `position`. */
  distanceNearest(position: Position): number;
  /** The line between two distances along the route (either way round), one line per piece it crosses. */
  lineBetween(fromM: number, toM: number): Position[][];
  /**
   * The same stretch, with each point's distance along the route, in walking order: from `fromM` to `toM`,
   * so backwards along the route when `toM` < `fromM`.
   */
  stretchBetween(fromM: number, toM: number): LineStretch[];
}

/** A piece of line with the distance along the route of each of its points. */
export interface LineStretch {
  points: Position[];
  alongM: number[];
}

function interpolate(from: Position, to: Position, fraction: number): Position {
  return [from[0] + (to[0] - from[0]) * fraction, from[1] + (to[1] - from[1]) * fraction];
}

/** How far along the segment from `start` to `end` the point nearest `position` is (0 to 1), and how far away. */
function projectOntoSegment(position: Position, start: Position, end: Position) {
  // Local flat approximation: shrink longitude by the cosine of the latitude so both axes are in similar units.
  const xScale = Math.cos(toRadians(position[1]));
  const segmentX = (end[0] - start[0]) * xScale;
  const segmentY = end[1] - start[1];
  const pointX = (position[0] - start[0]) * xScale;
  const pointY = position[1] - start[1];
  const lengthSquared = segmentX ** 2 + segmentY ** 2;
  const fraction =
    lengthSquared === 0 ? 0 : Math.min(1, Math.max(0, (pointX * segmentX + pointY * segmentY) / lengthSquared));
  return { fraction, distanceSquared: (pointX - fraction * segmentX) ** 2 + (pointY - fraction * segmentY) ** 2 };
}

/** Finds points on the line by distance along the route, and distances by point. Null if line and profile differ. */
export function createRouteLocator(geometry: RouteGeometry, profile: ElevationProfile): RouteLocator | null {
  const distancesByPiece = profileDistancesOfPoints(geometry, profile);
  if (!distancesByPiece) return null;
  const pieces = geometry.geometry.coordinates;

  const positionInPiece = (pieceIndex: number, distanceM: number): Position => {
    const points = pieces[pieceIndex];
    const distances = distancesByPiece[pieceIndex];
    const index = lastIndexAtMost(distances, distanceM, 0, distances.length - 1);
    if (index === distances.length - 1) return points[index];
    const span = distances[index + 1] - distances[index];
    const fraction = span > 0 ? Math.min(1, Math.max(0, (distanceM - distances[index]) / span)) : 0;
    return interpolate(points[index], points[index + 1], fraction);
  };

  const stretchBetween = (fromM: number, toM: number): LineStretch[] => {
    const lowM = Math.min(fromM, toM);
    const highM = Math.max(fromM, toM);
    const forwards = distancesByPiece.flatMap((distances, pieceIndex): LineStretch[] => {
      if (distances.at(-1)! <= lowM || distances[0] >= highM) return [];
      const startM = Math.max(lowM, distances[0]);
      const endM = Math.min(highM, distances.at(-1)!);
      const insideIndexes = distances.flatMap((distanceM, index) =>
        distanceM > lowM && distanceM < highM ? [index] : [],
      );
      return [
        {
          points: [
            positionInPiece(pieceIndex, startM),
            ...insideIndexes.map((index) => pieces[pieceIndex][index]),
            positionInPiece(pieceIndex, endM),
          ],
          alongM: [startM, ...insideIndexes.map((index) => distances[index]), endM],
        },
      ];
    });
    if (toM >= fromM) return forwards;
    return forwards
      .toReversed()
      .map(({ points, alongM }) => ({ points: points.toReversed(), alongM: alongM.toReversed() }));
  };

  return {
    positionAt(distanceM) {
      const pieceIndex = Math.max(
        0,
        distancesByPiece.findLastIndex((distances) => distances[0] <= distanceM),
      );
      return positionInPiece(pieceIndex, distanceM);
    },

    lineBetween(fromM, toM) {
      return stretchBetween(Math.min(fromM, toM), Math.max(fromM, toM)).map((stretch) => stretch.points);
    },

    stretchBetween,

    distanceNearest(position) {
      let nearest = { distanceSquared: Number.POSITIVE_INFINITY, distanceM: 0 };
      pieces.forEach((points, pieceIndex) => {
        const distances = distancesByPiece[pieceIndex];
        for (let index = 0; index < points.length - 1; index++) {
          const { fraction, distanceSquared } = projectOntoSegment(position, points[index], points[index + 1]);
          if (distanceSquared < nearest.distanceSquared) {
            const distanceM = distances[index] + fraction * (distances[index + 1] - distances[index]);
            nearest = { distanceSquared, distanceM };
          }
        }
      });
      return nearest.distanceM;
    },
  };
}
