import { useMemo, useState } from "react";

import { DEFAULT_PLACES_RADIUS_M, lookupRadiusM, type PlaceAlongRoute, type PlaceCategory } from "./place-data";
import type { PlacesStretch } from "./places-stretches";
import { useRememberedPlaceCategories } from "./remembered-place-categories";
import { usePlacesLookups } from "./use-places-lookups";

/** The radius choices offered for places, in metres. */
export const PLACES_RADIUS_CHOICES_M = [1000, DEFAULT_PLACES_RADIUS_M, 5000] as const;

export interface PlacesAlongRoute {
  radiusM: number;
  setRadiusM: (radiusM: number) => void;
  /** The kinds of place switched on. None to start with: a route opens with just the route (PLAN A3.1). */
  shownCategories: ReadonlySet<PlaceCategory>;
  toggleCategory: (category: PlaceCategory) => void;
  /** Places of the kinds switched on, in the order you reach them. Null while nothing is switched on. */
  places: PlaceAlongRoute[] | null;
  isLoading: boolean;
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
 * Switching kinds of place on and off, shared by the route page and the planner. Signed in, it starts with the kinds
 * the person last had on, and remembers each change for their account.
 */
export function useShownCategories() {
  const remembered = useRememberedPlaceCategories();
  const [shownCategories, setShownCategories] = useState<ReadonlySet<PlaceCategory>>(
    () => new Set(remembered.categories),
  );
  function toggleCategory(category: PlaceCategory) {
    const next = new Set(shownCategories);
    if (next.has(category)) next.delete(category);
    else next.add(category);
    setShownCategories(next);
    remembered.remember([...next]);
  }
  return { shownCategories, toggleCategory };
}

/**
 * The places along a route, fetched on demand: one request per kind of place switched on (PLAN 1.14). Along a route
 * too long to look up whole, only along the chosen `stretch`.
 */
export function usePlacesAlongRoute(slug: string, stretch: PlacesStretch | null = null): PlacesAlongRoute {
  const [radiusM, setRadiusM] = useState<number>(DEFAULT_PLACES_RADIUS_M);
  const { shownCategories, toggleCategory } = useShownCategories();
  const paths = useMemo(
    () =>
      [...shownCategories].map((category) =>
        stretch ? stretchPlacesPath(stretch, radiusM, category) : placesPath(slug, radiusM, category),
      ),
    [slug, stretch, radiusM, shownCategories],
  );
  const { placesFor, isLoading } = usePlacesLookups(paths);

  const places = useMemo(
    () =>
      paths.length === 0
        ? null
        : paths.flatMap((path) => placesFor(path) ?? []).toSorted((a, b) => a.kmAlongRoute - b.kmAlongRoute),
    [paths, placesFor],
  );

  return { radiusM, setRadiusM, shownCategories, toggleCategory, places, isLoading };
}
