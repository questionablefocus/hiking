import {
  type BoundingBox,
  DEFAULT_ROUTE_LIST_LIMIT,
  isNationalNetwork,
  NETWORK_FILTERS,
  type NetworkFilter,
  type RouteGeometry,
  type ListedRoute,
  type RouteLines,
  type RouteSummary,
} from "./route-data";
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
  /** How much longer than Tobler's time it takes a thru-hiker, where it isn't 1 (the Appalachian Trail's 1.25). */
  thruHikeTimeFactor?: number;
  /**
   * Its stages', sections' and variants' names, without the route's name in front ("Section 03"), stages first.
   * Missing from an entry another country's run wrote before part names were in the overview.
   */
  partNames?: string[];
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

/** A route's words for name search, worked out once per route: its name, local name and ref's, and each part's. */
interface SearchWords {
  own: string[];
  parts: { name: string; words: string[] }[];
}

const searchWordsByRoute = new WeakMap<OverviewRoute, SearchWords>();

function searchWordsOf(route: OverviewRoute): SearchWords {
  let words = searchWordsByRoute.get(route);
  if (!words) {
    words = {
      own: wordsOf(`${route.name} ${route.localName ?? ""} ${route.ref ?? ""}`),
      parts: (route.partNames ?? []).map((name) => ({ name, words: wordsOf(name) })),
    };
    searchWordsByRoute.set(route, words);
  }
  return words;
}

/** A typed word this long or longer can find a route by one of its parts; shorter ones ("to", "s") would match most. */
const SHORTEST_PART_SEARCH_WORD = 3;

function startsSome(words: string[], typed: string): boolean {
  return words.some((word) => word.startsWith(typed));
}

/**
 * How a route matches the typed words (each must start a word): by its name, local name or ref (`{}`), or by them
 * and one of its
 * parts' names, if a typed word of 3 letters or more is in that part (`{ part }`: "pennine edale" or just "edale"
 * finds the Pennine Way by its stage "Edale to Crowden"). Null if it doesn't match.
 */
function nameMatchOf(route: OverviewRoute, typedWords: string[]): { part?: string } | null {
  const { own, parts } = searchWordsOf(route);
  if (typedWords.every((typed) => startsSome(own, typed))) return {};
  const part = parts.find(
    ({ words }) =>
      typedWords.every((typed) => startsSome(own, typed) || startsSome(words, typed)) &&
      typedWords.some((typed) => typed.length >= SHORTEST_PART_SEARCH_WORD && startsSome(words, typed)),
  );
  return part ? { part: part.name } : null;
}

/** Overview routes as the route list shows them, noting the part a name search found each by. */
export function listedRoutesOf(routes: OverviewRoute[], nameQuery: string | undefined): ListedRoute[] {
  const typedWords = nameQuery ? wordsOf(nameQuery) : [];
  return routes.map((route) => {
    const matchedPart = typedWords.length > 0 ? nameMatchOf(route, typedWords)?.part : undefined;
    return matchedPart ? { ...routeSummaryOf(route), matchedPart } : routeSummaryOf(route);
  });
}

function overlaps([west, south, east, north]: BoundingBox, [viewWest, viewSouth, viewEast, viewNorth]: BoundingBox) {
  return east >= viewWest && west <= viewEast && north >= viewSouth && south <= viewNorth;
}

export type BrowseCriteria = Pick<
  RouteFilters,
  "bbox" | "nameQuery" | "minDistanceM" | "maxDistanceM" | "maxAscentM" | "roundtrip" | "network"
>;

function parseNonNegativeParam(value: string | null): number | undefined {
  if (value === null || value.trim() === "") return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined;
}

function parseLoopParam(value: string | null): boolean | undefined {
  if (value === "true") return true;
  if (value === "false") return false;
  return undefined;
}

function parseNetworkParam(value: string | null): NetworkFilter | undefined {
  return value !== null && (NETWORK_FILTERS as readonly string[]).includes(value)
    ? (value as NetworkFilter)
    : undefined;
}

/** The search and filters in a query string. Each criterion is parsed independently so one bad param never drops the rest. */
export function browseCriteriaFrom(searchParams: URLSearchParams): BrowseCriteria {
  const minKm = parseNonNegativeParam(searchParams.get("minKm"));
  const maxKm = parseNonNegativeParam(searchParams.get("maxKm"));
  return {
    nameQuery: searchParams.get("q")?.trim() || undefined,
    minDistanceM: minKm === undefined ? undefined : minKm * 1000,
    maxDistanceM: maxKm === undefined ? undefined : maxKm * 1000,
    maxAscentM: parseNonNegativeParam(searchParams.get("maxAscent")),
    roundtrip: parseLoopParam(searchParams.get("loop")),
    network: parseNetworkParam(searchParams.get("network")),
  };
}

/** The routes reaching into the map view, in the order given. */
export function routesInView(routes: OverviewRoute[], view: BoundingBox): OverviewRoute[] {
  return routes.filter((route) => overlaps(route.bbox, view));
}

function matches(route: OverviewRoute, criteria: BrowseCriteria, typedWords: string[]): boolean {
  const { bbox, minDistanceM, maxDistanceM, maxAscentM, roundtrip, network } = criteria;
  if (bbox && !overlaps(route.bbox, bbox)) return false;
  if (typedWords.length > 0 && !nameMatchOf(route, typedWords)) return false;
  if (minDistanceM !== undefined && route.distanceM < minDistanceM) return false;
  if (maxDistanceM !== undefined && route.distanceM > maxDistanceM) return false;
  if (maxAscentM !== undefined && (route.ascentM === null || route.ascentM > maxAscentM)) return false;
  if (roundtrip !== undefined && route.roundtrip !== roundtrip) return false;
  if (network && isNationalNetwork(route.network) !== (network === "national")) return false;
  return true;
}

const byName = new Intl.Collator("en", { sensitivity: "base", numeric: true });

/** Each routes list in browsing order, sorted once: filtering keeps the order, so every search reuses it. */
const browsingOrders = new WeakMap<readonly OverviewRoute[], OverviewRoute[]>();

function inBrowsingOrder(routes: readonly OverviewRoute[]): OverviewRoute[] {
  let ordered = browsingOrders.get(routes);
  if (!ordered) {
    ordered = routes.toSorted(
      (a, b) =>
        Number(isNationalNetwork(b.network)) - Number(isNationalNetwork(a.network)) || byName.compare(a.name, b.name),
    );
    browsingOrders.set(routes, ordered);
  }
  return ordered;
}

/** The routes matching the criteria: national and international trails first, then by name. */
export function browseRoutes(routes: readonly OverviewRoute[], criteria: BrowseCriteria): OverviewRoute[] {
  const typedWords = criteria.nameQuery ? wordsOf(criteria.nameQuery) : [];
  return inBrowsingOrder(routes).filter((route) => matches(route, criteria, typedWords));
}

/** An overview route as the route list shows routes. */
export function routeSummaryOf(route: OverviewRoute): RouteSummary {
  const { slug, name, ref, distanceM, ascentM, descentM, roundtrip, bbox, walkingSeconds, thruHikeTimeFactor } = route;
  const summary: RouteSummary = {
    slug,
    kind: "route",
    name,
    ref,
    distanceM,
    ascentM,
    descentM,
    roundtrip,
    bbox,
    walkingSeconds,
  };
  return thruHikeTimeFactor === undefined ? summary : { ...summary, thruHikeTimeFactor };
}

/** The lines of these routes for the map, regional ones marked so they're drawn lighter. */
export function linesOfRoutes(lines: OverviewLines, routes: readonly Pick<RouteSummary, "slug">[]): RouteLines {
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
