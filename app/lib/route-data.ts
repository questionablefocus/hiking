/** Route data as the API returns it and the UI uses it. Safe to import in the browser. */

export type RouteKind = "route" | "stage" | "variant";

/** West, south, east, north in WGS84 degrees. */
export type BoundingBox = [number, number, number, number];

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
  /** Walking time at an average pace (Tobler's function along the profile). Null if the profile is missing. */
  walkingSeconds: number | null;
}

export interface RouteLink {
  slug: string;
  name: string;
}

export interface RouteDetail extends RouteSummary {
  id: string;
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
  /** The route this stage or variant belongs to. */
  parent: RouteLink | null;
  /** Stages in walking order. */
  stages: RouteSummary[];
  variants: RouteSummary[];
}
