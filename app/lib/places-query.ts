import { DEFAULT_PLACES_RADIUS_M, MAX_PLACES_RADIUS_M, PLACE_CATEGORIES, type PlaceCategory } from "./place-data";
import type { PlacesQuery } from "./places-along-route.server";

export class InvalidPlacesQuery extends Error {}

function isPlaceCategory(value: string): value is PlaceCategory {
  return (PLACE_CATEGORIES as readonly string[]).includes(value);
}

function parseRadius(value: string | null): number {
  if (value === null || value === "") return DEFAULT_PLACES_RADIUS_M;
  const radiusM = Number(value);
  if (!Number.isInteger(radiusM) || radiusM < 1 || radiusM > MAX_PLACES_RADIUS_M) {
    throw new InvalidPlacesQuery(`radius must be a whole number of metres from 1 to ${MAX_PLACES_RADIUS_M}`);
  }
  return radiusM;
}

function parseCategories(value: string | null): PlaceCategory[] {
  if (value === null || value === "") return [...PLACE_CATEGORIES];
  const categories = [...new Set(value.split(",").map((category) => category.trim()))];
  const unknown = categories.filter((category) => !isPlaceCategory(category));
  if (unknown.length > 0) {
    throw new InvalidPlacesQuery(
      `Unknown categories: ${unknown.join(", ")}. Use any of ${PLACE_CATEGORIES.join(", ")}`,
    );
  }
  return categories as PlaceCategory[];
}

/**
 * Reads `GET /api/routes/:slug/places` query parameters: radius (metres, default 2000, at most 5000) and
 * categories (comma-separated, default all). Throws InvalidPlacesQuery with a message if one is malformed.
 */
export function placesQueryFromSearchParams(params: URLSearchParams): PlacesQuery {
  return { radiusM: parseRadius(params.get("radius")), categories: parseCategories(params.get("categories")) };
}
