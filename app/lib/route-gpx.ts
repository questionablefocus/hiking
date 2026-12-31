import type { Position, RouteGeometry } from "./route-data";
import { heightsOfPoints } from "./route-measure";
import type { ElevationProfile } from "./walking-time";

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

/** The licence notice from docs/data-sources.md ("GPX metadata"). GPX files count as ODbL database extracts. */
const LICENCE_NOTICE =
  `Route and place data © OpenStreetMap contributors, available under the Open Database License (ODbL) 1.0: ${ODBL_URL} (see ${OSM_COPYRIGHT_URL}). ` +
  "Elevation produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved. " +
  "The organisations in charge of the Copernicus programme by law or by delegation do not incur any liability for any use of the Copernicus WorldDEM-30. " +
  `Data sources and licences: ${DATA_SOURCES_URL}`;

// XML 1.0 forbids C0 control characters other than tab, LF and CR, plus U+FFFE and U+FFFF.
// oxlint-disable-next-line no-control-regex
const ILLEGAL_XML_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g;

export function escapeXml(text: string): string {
  return text
    .replaceAll(ILLEGAL_XML_CHARS, "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

export function trackSegment(points: Position[], heights: number[] | null): string {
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

/** A GPX 1.1 document: the metadata with the licence notices, then `body` (waypoints first, then tracks). */
export function gpxDocument(name: string, generatedAt: Date, body: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Hiking (${SITE_URL})" xmlns="http://www.topografix.com/GPX/1/1">
${metadata(name, generatedAt)}
${body}
</gpx>
`;
}

/** A track named `name`, linking to `pageUrl`, from its segments. */
export function track(name: string, pageUrl: string, segments: string[]): string {
  return `<trk>
<name>${escapeXml(name)}</name>
<link href="${escapeXml(pageUrl)}"><text>${escapeXml(name)} on Hiking</text></link>
${segments.join("\n")}
</trk>`;
}

/**
 * A GPX 1.1 track of the route, one segment per walkable piece, with heights from the elevation profile
 * and the licence notices in its metadata.
 */
export function routeGpx({ name, pageUrl, geometry, profile, generatedAt }: RouteGpxInput): string {
  const heightsByPiece = profile ? heightsOfPoints(geometry, profile) : null;
  const segments = geometry.geometry.coordinates.map((points, pieceIndex) =>
    trackSegment(points, heightsByPiece?.[pieceIndex] ?? null),
  );
  return gpxDocument(name, generatedAt, track(name, pageUrl, segments));
}
