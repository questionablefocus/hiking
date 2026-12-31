import { type BoundingBox, NETWORK_FILTERS, type NetworkFilter, type RouteKind } from "./route-data";
import type { RouteFilters } from "./routes.server";

const ROUTE_KINDS: RouteKind[] = ["route", "stage", "variant"];
const MAX_ROUTE_LIST_LIMIT = 200;
const MAX_NAME_QUERY_LENGTH = 200;

export class InvalidRouteFilter extends Error {}

function parseNonNegativeNumber(name: string, value: string | null): number | undefined {
  const trimmed = value?.trim() ?? "";
  if (trimmed === "") return undefined;
  const number = Number(trimmed);
  if (!Number.isFinite(number) || number < 0) throw new InvalidRouteFilter(`${name} must be a number of 0 or more`);
  return number;
}

function parseBoundingBox(value: string | null): BoundingBox | undefined {
  const trimmed = value?.trim() ?? "";
  if (trimmed === "") return undefined;
  const segments = trimmed.split(",").map((segment) => segment.trim());
  if (segments.length !== 4 || segments.some((segment) => segment === "")) {
    throw new InvalidRouteFilter("bbox must be west,south,east,north in degrees");
  }
  const numbers = segments.map(Number);
  const [west, south, east, north] = numbers;
  const isValid =
    numbers.every(Number.isFinite) &&
    west >= -180 &&
    east <= 180 &&
    west <= east &&
    south >= -90 &&
    north <= 90 &&
    south <= north;
  if (!isValid) throw new InvalidRouteFilter("bbox must be west,south,east,north in degrees");
  return [west, south, east, north];
}

function parseLoop(value: string | null): boolean | undefined {
  const trimmed = value?.trim() ?? "";
  if (trimmed === "") return undefined;
  if (trimmed === "true" || trimmed === "false") return trimmed === "true";
  throw new InvalidRouteFilter("loop must be true or false");
}

function parseKind(value: string | null): RouteKind {
  const trimmed = value?.trim() ?? "";
  if (trimmed === "") return "route";
  if (ROUTE_KINDS.includes(trimmed as RouteKind)) return trimmed as RouteKind;
  throw new InvalidRouteFilter(`kind must be one of ${ROUTE_KINDS.join(", ")}`);
}

function parseNetwork(value: string | null): NetworkFilter | undefined {
  const trimmed = value?.trim() ?? "";
  if (trimmed === "") return undefined;
  if (NETWORK_FILTERS.includes(trimmed as NetworkFilter)) return trimmed as NetworkFilter;
  throw new InvalidRouteFilter(`network must be one of ${NETWORK_FILTERS.join(", ")}`);
}

function parseLimit(value: string | null): number | undefined {
  const limit = parseNonNegativeNumber("limit", value);
  if (limit === undefined) return undefined;
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_ROUTE_LIST_LIMIT)
    throw new InvalidRouteFilter(`limit must be a whole number from 1 to ${MAX_ROUTE_LIST_LIMIT}`);
  return limit;
}

function parseNameQuery(value: string | null): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed.slice(0, MAX_NAME_QUERY_LENGTH) : undefined;
}

function kilometresToMetres(kilometres: number | undefined): number | undefined {
  return kilometres === undefined ? undefined : kilometres * 1000;
}

/**
 * Reads `GET /api/routes` query parameters: bbox, q, minKm, maxKm, maxAscent (metres), loop, network (national or
 * regional), kind and limit.
 * Throws InvalidRouteFilter with a message for the caller if one is malformed.
 */
export function routeFiltersFromSearchParams(params: URLSearchParams): RouteFilters {
  return {
    bbox: parseBoundingBox(params.get("bbox")),
    nameQuery: parseNameQuery(params.get("q")),
    minDistanceM: kilometresToMetres(parseNonNegativeNumber("minKm", params.get("minKm"))),
    maxDistanceM: kilometresToMetres(parseNonNegativeNumber("maxKm", params.get("maxKm"))),
    maxAscentM: parseNonNegativeNumber("maxAscent", params.get("maxAscent")),
    roundtrip: parseLoop(params.get("loop")),
    network: parseNetwork(params.get("network")),
    kind: parseKind(params.get("kind")),
    limit: parseLimit(params.get("limit")),
  };
}
