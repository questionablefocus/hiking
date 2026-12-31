import {
  DEFAULT_PLACES_RADIUS_M,
  isPlaceCategory,
  MAX_PLACES_RADIUS_M,
  MAX_PLACES_STRETCH_KM,
  isResupply,
  RESUPPLY_RADIUS_M,
  PLACE_CATEGORIES,
  type PlaceCategory,
} from "./place-data";
import type { PlacesQuery } from "./places-along-route.server";

export class InvalidPlacesQuery extends Error {}

const ALLOWED_RADII_M: readonly number[] = [1000, DEFAULT_PLACES_RADIUS_M, MAX_PLACES_RADIUS_M];
const ALLOWED_RESUPPLY_RADII_M: readonly number[] = [...ALLOWED_RADII_M, RESUPPLY_RADIUS_M];

/**
 * Resupply (shops and post offices) can be looked up at 1, 2, 5 or 20 km; other kinds at 1, 2 or 5 km.
 * Restricting radius to the UI's choices keeps the edge cache small and shared across visitors.
 */
function parseRadius(value: string | null, categories: PlaceCategory[]): number {
  const trimmed = value?.trim() ?? "";
  if (trimmed === "") return DEFAULT_PLACES_RADIUS_M;
  const radiusM = Number(trimmed);
  const allowed = categories.every(isResupply) ? ALLOWED_RESUPPLY_RADII_M : ALLOWED_RADII_M;
  if (!Number.isInteger(radiusM) || !allowed.includes(radiusM)) {
    throw new InvalidPlacesQuery(`radius must be one of ${allowed.join(", ")} metres for these kinds`);
  }
  return radiusM;
}

function parseCategories(value: string | null): PlaceCategory[] {
  const trimmed = value?.trim() ?? "";
  if (trimmed === "") return [...PLACE_CATEGORIES];
  const categories = [...new Set(trimmed.split(",").map((category) => category.trim()))];
  const unknown = categories.filter((category) => !isPlaceCategory(category));
  if (unknown.length > 0) {
    throw new InvalidPlacesQuery(
      `Unknown categories: ${unknown.join(", ")}. Use any of ${PLACE_CATEGORIES.join(", ")}`,
    );
  }
  return categories as PlaceCategory[];
}

/** Points along the route are rounded to this many km, so nearby points (a night's stop being dragged) share answers. */
export const NEAR_KM_STEP = 0.5;

function parseNearKm(value: string | null): number | undefined {
  const trimmed = value?.trim() ?? "";
  if (trimmed === "") return undefined;
  const km = Number(trimmed);
  if (!Number.isFinite(km) || km < 0 || km > 20_000)
    throw new InvalidPlacesQuery("near must be a km mark along the route");
  return Math.round(km / NEAR_KM_STEP) * NEAR_KM_STEP;
}

function parseStretchKm(from: string | null, to: string | null): [number, number] | undefined {
  const fromTrimmed = from?.trim() ?? "";
  const toTrimmed = to?.trim() ?? "";
  if (fromTrimmed === "" && toTrimmed === "") return undefined;
  if (fromTrimmed === "" || toTrimmed === "") {
    throw new InvalidPlacesQuery("from and to must be km marks along the route, from before to");
  }
  const [fromKm, toKm] = [Number(fromTrimmed), Number(toTrimmed)];
  if (!Number.isFinite(fromKm) || !Number.isFinite(toKm) || fromKm < 0 || toKm <= fromKm) {
    throw new InvalidPlacesQuery("from and to must be km marks along the route, from before to");
  }
  if (toKm - fromKm > MAX_PLACES_STRETCH_KM) {
    throw new InvalidPlacesQuery(`from and to can be at most ${MAX_PLACES_STRETCH_KM} km apart`);
  }
  return [fromKm, toKm];
}

/**
 * Reads `GET /api/routes/:slug/places` query parameters: radius (metres: 1000, 2000, 5000, or 20000 for resupply;
 * default 2000), categories (comma-separated, default all) and near (a km mark: only places within NEAR_POINT_WINDOW_M
 * of it along the route, rounded to the nearest 0.5 km), and from and to (km marks: only places along that stretch, at
 * most MAX_PLACES_STRETCH_KM long). Throws InvalidPlacesQuery with a message if one is malformed.
 */
export function placesQueryFromSearchParams(params: URLSearchParams): PlacesQuery {
  const categories = parseCategories(params.get("categories"));
  return {
    radiusM: parseRadius(params.get("radius"), categories),
    categories,
    nearKm: parseNearKm(params.get("near")),
    stretchKm: parseStretchKm(params.get("from"), params.get("to")),
  };
}
