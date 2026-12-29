import type { BoundingBox, Position } from "./route-data";

/**
 * Finding what's near a route: the line cut into short chunks, each with a bounding box for a cheap
 * "what's around here" lookup, and the exact distance from a point to the line and how far along it that is.
 * Only type imports, so Node scripts can use it as well as the Worker.
 */

const METRES_PER_DEGREE_OF_LATITUDE = 111_320;
/** Numbers per segment in a chunk's packed segments: start x and y, end x and y, distance along at each end. */
const SEGMENT_STRIDE = 6;

/**
 * A few kilometres of the route: the box around it, and its segments in metres on a flat projection centred on the
 * chunk, packed into one array so measuring a point against them is plain arithmetic. Over a chunk plus a few
 * kilometres either side, the flat projection is out by well under a metre.
 */
export interface RouteChunk {
  bbox: BoundingBox;
  /** The stretch of the route the chunk covers, in metres along it. */
  fromAlongM: number;
  toAlongM: number;
  origin: { lon: number; lat: number; metresPerDegreeOfLongitude: number };
  /** For each segment: start x, start y, end x, end y (metres from the origin), distance along at start, at end. */
  segments: Float64Array;
}

export interface NearestPointOnRoute {
  /** How far the point is from the line, in metres. */
  offRouteM: number;
  /** How far along the route the nearest point of the line is, in metres. */
  alongRouteM: number;
}

function metresPerDegreeOfLongitudeAt(latitude: number): number {
  return METRES_PER_DEGREE_OF_LATITUDE * Math.cos((latitude * Math.PI) / 180);
}

function boundingBoxOf(points: Position[]): BoundingBox {
  const box: BoundingBox = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [lon, lat] of points) {
    box[0] = Math.min(box[0], lon);
    box[1] = Math.min(box[1], lat);
    box[2] = Math.max(box[2], lon);
    box[3] = Math.max(box[3], lat);
  }
  return box;
}

/** A chunk from consecutive points of one piece and their distances along the route. */
function chunkOf(points: Position[], alongRouteM: number[]): RouteChunk {
  const bbox = boundingBoxOf(points);
  const origin = { lon: (bbox[0] + bbox[2]) / 2, lat: (bbox[1] + bbox[3]) / 2, metresPerDegreeOfLongitude: 0 };
  origin.metresPerDegreeOfLongitude = metresPerDegreeOfLongitudeAt(origin.lat);
  const segments = new Float64Array((points.length - 1) * SEGMENT_STRIDE);
  for (let index = 0; index < points.length - 1; index++) {
    const offset = index * SEGMENT_STRIDE;
    segments[offset] = (points[index][0] - origin.lon) * origin.metresPerDegreeOfLongitude;
    segments[offset + 1] = (points[index][1] - origin.lat) * METRES_PER_DEGREE_OF_LATITUDE;
    segments[offset + 2] = (points[index + 1][0] - origin.lon) * origin.metresPerDegreeOfLongitude;
    segments[offset + 3] = (points[index + 1][1] - origin.lat) * METRES_PER_DEGREE_OF_LATITUDE;
    segments[offset + 4] = alongRouteM[index];
    segments[offset + 5] = alongRouteM[index + 1];
  }
  return { bbox, fromAlongM: alongRouteM[0], toAlongM: alongRouteM.at(-1)!, origin, segments };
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
    let firstIndex = 0;
    for (let index = 1; index < points.length; index++) {
      const isLastPoint = index === points.length - 1;
      if (along[index] - along[firstIndex] >= chunkLengthM || isLastPoint) {
        chunks.push(chunkOf(points.slice(firstIndex, index + 1), along.slice(firstIndex, index + 1)));
        firstIndex = index;
      }
    }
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

/** The point of the chunk's stretch of line nearest to `position`. */
export function nearestPointOnChunk({ origin, segments }: RouteChunk, [lon, lat]: Position): NearestPointOnRoute {
  const x = (lon - origin.lon) * origin.metresPerDegreeOfLongitude;
  const y = (lat - origin.lat) * METRES_PER_DEGREE_OF_LATITUDE;
  let nearestSquared = Infinity;
  let nearestAlongM = 0;
  for (let offset = 0; offset < segments.length; offset += SEGMENT_STRIDE) {
    const startX = segments[offset];
    const startY = segments[offset + 1];
    const segmentX = segments[offset + 2] - startX;
    const segmentY = segments[offset + 3] - startY;
    const pointX = x - startX;
    const pointY = y - startY;
    const lengthSquared = segmentX * segmentX + segmentY * segmentY;
    const fraction =
      lengthSquared === 0 ? 0 : Math.min(1, Math.max(0, (pointX * segmentX + pointY * segmentY) / lengthSquared));
    const offX = pointX - fraction * segmentX;
    const offY = pointY - fraction * segmentY;
    const distanceSquared = offX * offX + offY * offY;
    if (distanceSquared < nearestSquared) {
      nearestSquared = distanceSquared;
      nearestAlongM = segments[offset + 4] + fraction * (segments[offset + 5] - segments[offset + 4]);
    }
  }
  return { offRouteM: Math.sqrt(nearestSquared), alongRouteM: nearestAlongM };
}

/** The chunks covering any of the stretch from `fromM` to `toM` along the route. */
export function chunksBetween(chunks: RouteChunk[], fromM: number, toM: number): RouteChunk[] {
  return chunks.filter((chunk) => chunk.toAlongM >= fromM && chunk.fromAlongM <= toM);
}

/** A chunk with its box grown by the search radius. */
export interface SearchedChunk {
  chunk: RouteChunk;
  box: BoundingBox;
}

/** Chunks whose grown boxes overlap in latitude, searched with one box query covering them all. */
export interface LatitudeBand {
  box: BoundingBox;
  chunks: SearchedChunk[];
}

/**
 * Groups chunks into bands of overlapping latitude, each searched with one query. The places index is on
 * (category, lat, lon), so a box query seeks on latitude and scans every longitude in it: one query per band reads
 * each place in the band once, where a query per chunk read it once for every chunk whose latitudes overlapped.
 */
export function latitudeBands(chunks: RouteChunk[], radiusM: number): LatitudeBand[] {
  const searched = chunks
    .map((chunk) => ({ chunk, box: expandBoundingBox(chunk.bbox, radiusM) }))
    .toSorted((a, b) => a.box[1] - b.box[1]);
  const bands: LatitudeBand[] = [];
  for (const entry of searched) {
    const band = bands.at(-1);
    if (band && entry.box[1] <= band.box[3]) {
      band.chunks.push(entry);
      band.box = [
        Math.min(band.box[0], entry.box[0]),
        band.box[1],
        Math.max(band.box[2], entry.box[2]),
        Math.max(band.box[3], entry.box[3]),
      ];
    } else {
      bands.push({ box: [...entry.box], chunks: [entry] });
    }
  }
  return bands;
}

export function boxContains([west, south, east, north]: BoundingBox, [lon, lat]: Position): boolean {
  return lon >= west && lon <= east && lat >= south && lat <= north;
}
