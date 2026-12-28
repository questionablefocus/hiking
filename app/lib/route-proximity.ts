import type { BoundingBox, Position } from "./route-data";

/**
 * Finding what's near a route: the line cut into short chunks, each with a bounding box for a cheap
 * "what's around here" lookup, and the exact distance from a point to the line and how far along it that is.
 * Only type imports, so Node scripts can use it as well as the Worker.
 */

const METRES_PER_DEGREE_OF_LATITUDE = 111_320;

/** One straight stretch of the line, with the distance along the route at each end. */
interface Segment {
  start: Position;
  end: Position;
  startAlongM: number;
  endAlongM: number;
}

/** A few kilometres of the route: its segments and the box around them. */
export interface RouteChunk {
  bbox: BoundingBox;
  segments: Segment[];
}

export interface NearestPointOnRoute {
  /** How far the point is from the line, in metres. */
  offRouteM: number;
  /** How far along the route the nearest point of the line is, in metres. */
  alongRouteM: number;
}

function boundingBoxOf(segments: Segment[]): BoundingBox {
  const box: BoundingBox = [Infinity, Infinity, -Infinity, -Infinity];
  for (const { start, end } of segments) {
    for (const [lon, lat] of [start, end]) {
      box[0] = Math.min(box[0], lon);
      box[1] = Math.min(box[1], lat);
      box[2] = Math.max(box[2], lon);
      box[3] = Math.max(box[3], lat);
    }
  }
  return box;
}

/**
 * Cuts the line into chunks of about `chunkLengthM` along the route. `alongRouteByPiece` gives the distance along
 * the route of every point of every piece (see profileDistancesOfPoints). Chunks never span a gap between pieces.
 */
export function chunkRouteLine(
  pieces: Position[][],
  alongRouteByPiece: number[][],
  chunkLengthM: number,
): RouteChunk[] {
  const chunks: RouteChunk[] = [];
  pieces.forEach((points, pieceIndex) => {
    const along = alongRouteByPiece[pieceIndex];
    let segments: Segment[] = [];
    for (let index = 0; index < points.length - 1; index++) {
      segments.push({
        start: points[index],
        end: points[index + 1],
        startAlongM: along[index],
        endAlongM: along[index + 1],
      });
      if (along[index + 1] - segments[0].startAlongM >= chunkLengthM) {
        chunks.push({ bbox: boundingBoxOf(segments), segments });
        segments = [];
      }
    }
    if (segments.length > 0) chunks.push({ bbox: boundingBoxOf(segments), segments });
  });
  return chunks;
}

/** The box grown by `radiusM` on every side, wide enough at the box's most poleward edge. */
export function expandBoundingBox([west, south, east, north]: BoundingBox, radiusM: number): BoundingBox {
  const latitudeMargin = radiusM / METRES_PER_DEGREE_OF_LATITUDE;
  const widestLatitude = Math.max(Math.abs(south), Math.abs(north)) + latitudeMargin;
  const longitudeMargin = latitudeMargin / Math.max(0.01, Math.cos((widestLatitude * Math.PI) / 180));
  return [west - longitudeMargin, south - latitudeMargin, east + longitudeMargin, north + latitudeMargin];
}

/** Where on one segment the point is nearest, worked out on a local flat projection in metres. */
function nearestOnSegment(position: Position, { start, end, startAlongM, endAlongM }: Segment): NearestPointOnRoute {
  const metresPerDegreeOfLongitude = METRES_PER_DEGREE_OF_LATITUDE * Math.cos((position[1] * Math.PI) / 180);
  const segmentX = (end[0] - start[0]) * metresPerDegreeOfLongitude;
  const segmentY = (end[1] - start[1]) * METRES_PER_DEGREE_OF_LATITUDE;
  const pointX = (position[0] - start[0]) * metresPerDegreeOfLongitude;
  const pointY = (position[1] - start[1]) * METRES_PER_DEGREE_OF_LATITUDE;
  const lengthSquared = segmentX ** 2 + segmentY ** 2;
  const fraction =
    lengthSquared === 0 ? 0 : Math.min(1, Math.max(0, (pointX * segmentX + pointY * segmentY) / lengthSquared));
  return {
    offRouteM: Math.hypot(pointX - fraction * segmentX, pointY - fraction * segmentY),
    alongRouteM: startAlongM + fraction * (endAlongM - startAlongM),
  };
}

/** The point of the chunk's stretch of line nearest to `position`. */
export function nearestPointOnChunk(chunk: RouteChunk, position: Position): NearestPointOnRoute {
  let nearest: NearestPointOnRoute = { offRouteM: Infinity, alongRouteM: 0 };
  for (const segment of chunk.segments) {
    const candidate = nearestOnSegment(position, segment);
    if (candidate.offRouteM < nearest.offRouteM) nearest = candidate;
  }
  return nearest;
}
