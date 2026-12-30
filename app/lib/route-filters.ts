import type { BoundingBox, RouteKind } from "./route-data";
import { NETWORK_FILTERS, type NetworkFilter } from "./route-overview";
import type { RouteFilters } from "./routes.server";

const ROUTE_KINDS: RouteKind[] = ["route", "stage", "variant"];
const MAX_ROUTE_LIST_LIMIT = 200;

export class InvalidRouteFilter extends Error {}

function parseNonNegativeNumber(name: string, value: string | null): number | undefined {
  if (value === null || value === "") return undefined;
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0) throw new InvalidRouteFilter(`${name} must be a number of 0 or more`);
  return number;
}

function parseBoundingBox(value: string | null): BoundingBox | undefined {
  if (value === null || value === "") return undefined;
  const numbers = value.split(",").map(Number);
  const [west, south, east, north] = numbers;
  const isValid =
    numbers.length === 4 &&
    numbers.every(Number.isFinite) &&
    west <= east &&
    south <= north &&
    south >= -90 &&
    north <= 90;
  if (!isValid) throw new InvalidRouteFilter("bbox must be west,south,east,north in degrees");
  return [Math.max(west, -180), south, Math.min(east, 180), north];
}

function parseLoop(value: string | null): boolean | undefined {
  if (value === null || value === "") return undefined;
  if (value === "true" || value === "false") return value === "true";
  throw new InvalidRouteFilter("loop must be true or false");
}

function parseKind(value: string | null): RouteKind {
  if (value === null || value === "") return "route";
  if (ROUTE_KINDS.includes(value as RouteKind)) return value as RouteKind;
  throw new InvalidRouteFilter(`kind must be one of ${ROUTE_KINDS.join(", ")}`);
}

function parseNetwork(value: string | null): NetworkFilter | undefined {
  if (value === null || value === "") return undefined;
  if (NETWORK_FILTERS.includes(value as NetworkFilter)) return value as NetworkFilter;
  throw new InvalidRouteFilter(`network must be one of ${NETWORK_FILTERS.join(", ")}`);
}

function parseLimit(value: string | null): number | undefined {
  const limit = parseNonNegativeNumber("limit", value);
  if (limit === undefined) return undefined;
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_ROUTE_LIST_LIMIT)
    throw new InvalidRouteFilter(`limit must be a whole number from 1 to ${MAX_ROUTE_LIST_LIMIT}`);
  return limit;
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
    nameQuery: params.get("q")?.trim() || undefined,
    minDistanceM: kilometresToMetres(parseNonNegativeNumber("minKm", params.get("minKm"))),
    maxDistanceM: kilometresToMetres(parseNonNegativeNumber("maxKm", params.get("maxKm"))),
    maxAscentM: parseNonNegativeNumber("maxAscent", params.get("maxAscent")),
    roundtrip: parseLoop(params.get("loop")),
    network: parseNetwork(params.get("network")),
    kind: parseKind(params.get("kind")),
    limit: parseLimit(params.get("limit")),
  };
}
