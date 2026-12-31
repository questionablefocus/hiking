import { useMemo, useState } from "react";

import { lookupRadiusM, type PlaceAlongRoute, type PlaceCategory } from "./place-data";
import type { PlacesStretch } from "./places-stretches";
import { usePlacesLookups } from "./use-places-lookups";
import { useSettings } from "./use-settings";

export interface PlacesAlongRoute {
  /** How far from the route places are shown (settings). */
  radiusM: number;
  /** The kinds of place shown (settings): none until chosen, so a route opens with just the route (PLAN A3.1). */
  shownCategories: ReadonlySet<PlaceCategory>;
  /** Places of the kinds shown, in the order you reach them. Null while none are chosen. */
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
 * Switching kinds of place on and off in the planner, starting with the kinds chosen in settings. A change here is for
 * this plan alone.
 */
export function useShownCategories() {
  const [{ placeCategories }] = useSettings();
  const [shownCategories, setShownCategories] = useState<ReadonlySet<PlaceCategory>>(() => new Set(placeCategories));
  function toggleCategory(category: PlaceCategory) {
    const next = new Set(shownCategories);
    if (next.has(category)) next.delete(category);
    else next.add(category);
    setShownCategories(next);
  }
  return { shownCategories, toggleCategory };
}

/**
 * The places along a route of the kinds chosen in settings, fetched on demand: one request per kind (PLAN 1.14), of
 * those `offeredCategories` the route can have. Along a route too long to look up whole, only along `stretch`.
 */
export function usePlacesAlongRoute(
  slug: string,
  stretch: PlacesStretch | null,
  offeredCategories: readonly PlaceCategory[],
): PlacesAlongRoute {
  const [{ placeCategories, placesRadiusM: radiusM }] = useSettings();
  // Kinds of place the route can't have (shelters off the US trails) aren't looked up.
  const shownCategories = useMemo(
    () => new Set(placeCategories.filter((category) => offeredCategories.includes(category))),
    [placeCategories, offeredCategories],
  );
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

  return { radiusM, shownCategories, places, isLoading };
}
