import {
  type BoundingBox,
  DEFAULT_ROUTE_LIST_LIMIT,
  isNationalNetwork,
  type RouteGeometry,
  type RouteLines,
  type RouteSummary,
} from "./route-data";
import { InvalidRouteFilter, routeFiltersFromSearchParams } from "./route-filters";
import type { RouteFilters } from "./routes.server";

/**
 * Browsing every main route at once, from the overview the routes import writes to R2 (docs/schema.md, "The
 * browsing overview"): each route's summary in one file and its line in another. The list and map filter and sort
 * them in the browser, so moving the map costs no requests. Safe to import in the browser.
 */

/** A main route's summary in overview/routes-<hash>.json. */
export interface OverviewRoute {
  slug: string;
  name: string;
  /** OSM's name in the local language, when the route shows another one. Overviews from before it have none. */
  localName?: string | null;
  ref: string | null;
  network: string | null;
  countries: string[];
  distanceM: number;
  ascentM: number | null;
  descentM: number | null;
  roundtrip: boolean;
  bbox: BoundingBox;
  walkingSeconds: number | null;
}

/** The current overview's browsing files, as named in overview/current.json (keys without "overview/"). */
export interface OverviewFiles {
  routes: string;
  lines: string;
}

/** overview/route-lines-<hash>.geojson: each main route's line simplified to 50 m, with its slug and network. */
export interface OverviewLines {
  type: "FeatureCollection";
  features: (RouteGeometry & { properties: { slug: string; network: string | null } })[];
}

/** How many routes the list shows at first, and how many more each "Show more" adds. */
export const ROUTES_PER_PAGE = DEFAULT_ROUTE_LIST_LIMIT;

/** The path the app serves an overview file at (`GET /api/overview/:file`). */
export function overviewFilePath(file: string): string {
  return `/api/overview/${encodeURIComponent(file)}`;
}

/** Lower case, without accents, so "Llŷn" matches "llyn" (as the name search in D1 does). */
function searchable(text: string): string {
  return text.normalize("NFD").replaceAll(/\p{M}/gu, "").toLowerCase();
}

function wordsOf(text: string): string[] {
  return searchable(text).match(/[\p{L}\p{N}]+/gu) ?? [];
}

/** Whether every word typed starts a word of the route's name, local name or ref (the D1 name search's rule). */
function matchesName(route: Pick<OverviewRoute, "name" | "localName" | "ref">, nameQuery: string): boolean {
  const routeWords = wordsOf(`${route.name} ${route.localName ?? ""} ${route.ref ?? ""}`);
  return wordsOf(nameQuery).every((typed) => routeWords.some((word) => word.startsWith(typed)));
}

function overlaps([west, south, east, north]: BoundingBox, [viewWest, viewSouth, viewEast, viewNorth]: BoundingBox) {
  return east >= viewWest && west <= viewEast && north >= viewSouth && south <= viewNorth;
}

export type BrowseCriteria = Pick<
  RouteFilters,
  "bbox" | "nameQuery" | "minDistanceM" | "maxDistanceM" | "maxAscentM" | "roundtrip" | "network"
>;

/** The search and filters in a query string. Malformed ones are ignored rather than failing the page. */
export function browseCriteriaFrom(searchParams: URLSearchParams): BrowseCriteria {
  try {
    const { nameQuery, minDistanceM, maxDistanceM, maxAscentM, roundtrip, network } =
      routeFiltersFromSearchParams(searchParams);
    return { nameQuery, minDistanceM, maxDistanceM, maxAscentM, roundtrip, network };
  } catch (error) {
    if (error instanceof InvalidRouteFilter) return {};
    throw error;
  }
}

/** The routes reaching into the map view, in the order given. */
export function routesInView(routes: OverviewRoute[], view: BoundingBox): OverviewRoute[] {
  return routes.filter((route) => overlaps(route.bbox, view));
}

function matches(route: OverviewRoute, criteria: BrowseCriteria): boolean {
  const { bbox, nameQuery, minDistanceM, maxDistanceM, maxAscentM, roundtrip, network } = criteria;
  if (bbox && !overlaps(route.bbox, bbox)) return false;
  if (nameQuery && !matchesName(route, nameQuery)) return false;
  if (minDistanceM !== undefined && route.distanceM < minDistanceM) return false;
  if (maxDistanceM !== undefined && route.distanceM > maxDistanceM) return false;
  if (maxAscentM !== undefined && (route.ascentM === null || route.ascentM > maxAscentM)) return false;
  if (roundtrip !== undefined && route.roundtrip !== roundtrip) return false;
  if (network && isNationalNetwork(route.network) !== (network === "national")) return false;
  return true;
}

const byName = new Intl.Collator("en", { sensitivity: "base", numeric: true });

/** The routes matching the criteria: national and international trails first, then by name. */
export function browseRoutes(routes: OverviewRoute[], criteria: BrowseCriteria): OverviewRoute[] {
  return routes
    .filter((route) => matches(route, criteria))
    .toSorted(
      (a, b) =>
        Number(isNationalNetwork(b.network)) - Number(isNationalNetwork(a.network)) || byName.compare(a.name, b.name),
    );
}

/** An overview route as the route list shows routes. */
export function routeSummaryOf(route: OverviewRoute): RouteSummary {
  const { slug, name, ref, distanceM, ascentM, descentM, roundtrip, bbox, walkingSeconds } = route;
  return { slug, kind: "route", name, ref, distanceM, ascentM, descentM, roundtrip, bbox, walkingSeconds };
}

/** The lines of these routes for the map, regional ones marked so they're drawn lighter. */
export function linesOfRoutes(lines: OverviewLines, routes: OverviewRoute[]): RouteLines {
  const slugs = new Set(routes.map((route) => route.slug));
  return {
    type: "FeatureCollection",
    features: lines.features
      .filter((feature) => slugs.has(feature.properties.slug))
      .map(({ type, geometry, properties: { slug, network } }) => ({
        type,
        geometry,
        properties: { slug, regional: !isNationalNetwork(network) },
      })),
  };
}
