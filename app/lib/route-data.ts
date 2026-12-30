/** Route data as the API returns it and the UI uses it. Safe to import in the browser. */

import routeBrowsing from "../../config/route-browsing.json";

export type RouteKind = "route" | "stage" | "variant";

/** OSM `network` codes of international and national trails; every other route is regional. */
export const NATIONAL_NETWORK_CODES = ["iwn", "nwn"] as const;
export const NETWORK_FILTERS = ["national", "regional"] as const;
/** National covers international trails too; regional is everything else (including routes with no network). */
export type NetworkFilter = (typeof NETWORK_FILTERS)[number];

export function isNationalNetwork(network: string | null): boolean {
  return (NATIONAL_NETWORK_CODES as readonly (string | null)[]).includes(network);
}

/** How many routes a list returns unless asked for fewer or more. */
export const DEFAULT_ROUTE_LIST_LIMIT = 50;

/**
 * Main routes shorter than this aren't browsed or searched (config/route-browsing.json, shared with the routes import,
 * which leaves them out of the overview). Their pages stay reachable by link; stages and variants are listed whatever
 * their length.
 */
export const SHORTEST_LISTED_MAIN_ROUTE_M = routeBrowsing.shortestListedMainRouteKm * 1000;

/** West, south, east, north in WGS84 degrees. */
export type BoundingBox = [number, number, number, number];

/** The smallest box holding all these boxes, or undefined if there are none. */
export function boundingBoxAround(boxes: readonly BoundingBox[]): BoundingBox | undefined {
  if (boxes.length === 0) return undefined;
  return boxes.reduce<BoundingBox>(
    ([west, south, east, north], box) => [
      Math.min(west, box[0]),
      Math.min(south, box[1]),
      Math.max(east, box[2]),
      Math.max(north, box[3]),
    ],
    boxes[0],
  );
}

/** Share of the route's length per OSM tag value, in percent. */
export type LengthShare = Record<string, number>;

export interface RouteSummary {
  slug: string;
  kind: RouteKind;
  name: string;
  ref: string | null;
  distanceM: number;
  ascentM: number | null;
  descentM: number | null;
  roundtrip: boolean;
  bbox: BoundingBox;
  /** Walking time at Tobler's standard pace along the profile, without breaks. Null if the profile is missing. */
  walkingSeconds: number | null;
  /** How much longer than Tobler's time the route takes a thru-hiker (thruHikeOf), where it isn't 1. */
  thruHikeTimeFactor?: number;
}

export interface RouteLink {
  slug: string;
  name: string;
}

/** The row a stage or variant belongs to, and the main route above it when that row is itself a stage. */
export interface ParentLink extends RouteLink {
  parent: RouteLink | null;
}

/** A stage, and the sections inside it (stages of the stage, from routes grouped by name). */
export interface StageSummary extends RouteSummary {
  sections: RouteSummary[];
}

export interface RouteDetail extends RouteSummary {
  id: string;
  /** OSM's name in the local language, when the route shows another one (e.g. "Camiño Francés"). */
  localName: string | null;
  source: string;
  sourceRef: string;
  countries: string[];
  network: string | null;
  operator: string | null;
  website: string | null;
  waymark: string | null;
  distanceOfficialM: number | null;
  ferryM: number;
  pieceCount: number;
  minEleM: number | null;
  maxEleM: number | null;
  sacScaleShare: LengthShare;
  surfaceShare: LengthShare;
  importedAt: string;
  sourceUpdatedAt: string | null;
  /** The route (or stage) this stage or variant belongs to. */
  parent: ParentLink | null;
  /** Stages in walking order, each with its sections in walking order. */
  stages: StageSummary[];
  variants: RouteSummary[];
}

/** Longitude, latitude. */
export type Position = [number, number];

/** A route line as stored in R2 and served by the API: one inner line per walkable piece, in walking order. */
export interface RouteGeometry {
  type: "Feature";
  geometry: { type: "MultiLineString"; coordinates: Position[][] };
}

/** A route in a list, with the part a name search found it by, if it was one of its parts. */
export type ListedRoute = RouteSummary & { matchedPart?: string };

/**
 * Route lines for the map, each tagged with the route it belongs to. `regional` lines (when browsing every route)
 * are drawn lighter; a line without it is drawn bold.
 */
export interface RouteLines {
  type: "FeatureCollection";
  features: (RouteGeometry & { properties: { slug: string; regional?: boolean } })[];
}
