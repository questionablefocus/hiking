import type { ElevationProfile } from "./walking-time";

/** A route line as stored in R2: one inner line per walkable piece, in walking order. */
export interface RouteGeometry {
  type: "Feature";
  geometry: { type: "MultiLineString"; coordinates: [number, number][][] };
}

export interface RouteGpxInput {
  name: string;
  pageUrl: string;
  geometry: RouteGeometry;
  profile: ElevationProfile | null;
  generatedAt: Date;
}

const SITE_URL = "https://hiking.questionablefocus.com";
const DATA_SOURCES_URL = `${SITE_URL}/data`;
const ODBL_URL = "https://opendatacommons.org/licenses/odbl/1-0/";
const OSM_COPYRIGHT_URL = "https://www.openstreetmap.org/copyright";
const EARTH_RADIUS_M = 6_371_000;

/** The licence notice from docs/data-sources.md ("GPX metadata"). GPX files count as ODbL database extracts. */
const LICENCE_NOTICE =
  `Route and place data © OpenStreetMap contributors, available under the Open Database License (ODbL) 1.0: ${ODBL_URL} (see ${OSM_COPYRIGHT_URL}). ` +
  "Elevation produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved. " +
  "The organisations in charge of the Copernicus programme by law or by delegation do not incur any liability for any use of the Copernicus WorldDEM-30. " +
  `Data sources and licences: ${DATA_SOURCES_URL}`;

function escapeXml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function toRadians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

function metresBetween([lon1, lat1]: [number, number], [lon2, lat2]: [number, number]): number {
  const deltaLat = toRadians(lat2 - lat1);
  const deltaLon = toRadians(lon2 - lon1);
  const a =
    Math.sin(deltaLat / 2) ** 2 + Math.cos(toRadians(lat1)) * Math.cos(toRadians(lat2)) * Math.sin(deltaLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(a));
}

/** Height at a distance that lies between sample `index` and the next one, interpolated linearly. */
function heightBetweenSamples(profile: ElevationProfile, index: number, distanceM: number): number {
  const { distances_m: distances, elevations_m: elevations } = profile;
  const span = distances[index + 1] - distances[index];
  const fraction = span > 0 ? Math.min(1, Math.max(0, (distanceM - distances[index]) / span)) : 0;
  return elevations[index] + fraction * (elevations[index + 1] - elevations[index]);
}

function lengthsAlong(points: [number, number][]): number[] {
  const lengths = [0];
  for (let index = 1; index < points.length; index++) {
    lengths.push(lengths[index - 1] + metresBetween(points[index - 1], points[index]));
  }
  return lengths;
}

/**
 * Heights for each point of one piece of the line. The simplified line is slightly shorter than the profile's
 * full-resolution line, so each point is placed by its share of the piece's length.
 */
function heightsAlongPiece(points: [number, number][], profile: ElevationProfile, pieceIndex: number): number[] {
  const distances = profile.distances_m;
  const firstIndex = pieceIndex === 0 ? 0 : profile.piece_starts[pieceIndex - 1];
  const lastIndex = (profile.piece_starts[pieceIndex] ?? distances.length) - 1;
  const pieceStartM = distances[firstIndex];
  const pieceLengthM = distances[lastIndex] - pieceStartM;
  const lengthsAlongLine = lengthsAlong(points);
  const lineLengthM = lengthsAlongLine[lengthsAlongLine.length - 1] || 1;

  let sampleIndex = firstIndex;
  return lengthsAlongLine.map((lengthM) => {
    const distanceM = pieceStartM + (lengthM / lineLengthM) * pieceLengthM;
    while (sampleIndex < lastIndex && distances[sampleIndex + 1] < distanceM) sampleIndex++;
    return sampleIndex === lastIndex
      ? profile.elevations_m[lastIndex]
      : heightBetweenSamples(profile, sampleIndex, distanceM);
  });
}

function trackSegment(points: [number, number][], heights: number[] | null): string {
  const trackPoints = points.map(([lon, lat], index) => {
    const elevation = heights ? `<ele>${heights[index].toFixed(1)}</ele>` : "";
    return `<trkpt lat="${lat}" lon="${lon}">${elevation}</trkpt>`;
  });
  return `<trkseg>\n${trackPoints.join("\n")}\n</trkseg>`;
}

function metadata(name: string, generatedAt: Date): string {
  return `<metadata>
<name>${escapeXml(name)}</name>
<desc>${escapeXml(LICENCE_NOTICE)}</desc>
<author><name>Hiking</name><link href="${SITE_URL}"/></author>
<copyright author="OpenStreetMap contributors"><license>${ODBL_URL}</license></copyright>
<link href="${OSM_COPYRIGHT_URL}"><text>© OpenStreetMap contributors (ODbL)</text></link>
<link href="${DATA_SOURCES_URL}"><text>Data sources and licences</text></link>
<time>${generatedAt.toISOString()}</time>
</metadata>`;
}

/**
 * A GPX 1.1 track of the route, one segment per walkable piece, with heights from the elevation profile
 * and the licence notices in its metadata.
 */
export function routeGpx({ name, pageUrl, geometry, profile, generatedAt }: RouteGpxInput): string {
  const pieces = geometry.geometry.coordinates;
  const profileMatchesPieces = profile !== null && profile.piece_starts.length + 1 === pieces.length;
  const segments = pieces.map((points, pieceIndex) =>
    trackSegment(points, profileMatchesPieces ? heightsAlongPiece(points, profile, pieceIndex) : null),
  );
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Hiking (${SITE_URL})" xmlns="http://www.topografix.com/GPX/1/1">
${metadata(name, generatedAt)}
<trk>
<name>${escapeXml(name)}</name>
<link href="${escapeXml(pageUrl)}"><text>${escapeXml(name)} on Hiking</text></link>
${segments.join("\n")}
</trk>
</gpx>
`;
}
