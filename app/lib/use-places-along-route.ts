import { useMemo } from "react";

import { lookupRadiusM, type PlaceAlongRoute, type PlaceCategory } from "./place-data";
import type { PlacesStretch } from "./places-stretches";
import { type ChosenPlaces, useChosenPlaces } from "./use-chosen-places";
import { usePlacesLookups } from "./use-places-lookups";

export interface PlacesAlongRoute extends ChosenPlaces {
  /** Places of the kinds shown, in the order you reach them. Null while none are. */
  places: PlaceAlongRoute[] | null;
  isLoading: boolean;
  hasFailed: boolean;
  retry: () => void;
}

/**
 * A places-API path for one kind of place, along the whole route or (with `nearKm`) around one point on it, within
 * the chosen distance (or RESUPPLY_RADIUS_M for shops and post offices).
 */
export function placesPath(slug: string, radiusM: number, category: PlaceCategory, nearKm?: number): string {
  const near = nearKm === undefined ? "" : `&near=${Math.round(nearKm * 2) / 2}`;
  const radius = lookupRadiusM(category, radiusM);
  return `/api/routes/${encodeURIComponent(slug)}/places?radius=${radius}&categories=${category}${near}`;
}

/** A places-API path for one kind of place along a stretch of a very long route (placesStretchesOf). */
function stretchPlacesPath({ slug, stretchKm }: PlacesStretch, radiusM: number, category: PlaceCategory): string {
  const stretch = stretchKm ? `&from=${stretchKm[0]}&to=${stretchKm[1]}` : "";
  return `${placesPath(slug, radiusM, category)}${stretch}`;
}

/**
 * The places along a route through `countries`, of the kinds chosen in settings that it can have, fetched on demand:
 * one request per kind (PLAN 1.14). Along a route too long to look up whole, only along `stretch`.
 */
export function usePlacesAlongRoute(
  slug: string,
  stretch: PlacesStretch | null,
  countries: readonly string[],
): PlacesAlongRoute {
  const chosen = useChosenPlaces(countries);
  const { shownCategories, radiusM } = chosen;
  const paths = useMemo(
    () =>
      [...shownCategories].map((category) =>
        stretch ? stretchPlacesPath(stretch, radiusM, category) : placesPath(slug, radiusM, category),
      ),
    [slug, stretch, radiusM, shownCategories],
  );
  const { placesFor, isLoading, hasFailed, retry } = usePlacesLookups(paths);

  const places = useMemo(
    () =>
      paths.length === 0
        ? null
        : paths.flatMap((path) => placesFor(path) ?? []).toSorted((a, b) => a.kmAlongRoute - b.kmAlongRoute),
    [paths, placesFor],
  );

  return { ...chosen, places, isLoading, hasFailed, retry };
}
