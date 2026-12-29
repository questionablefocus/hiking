import { useEffect, useMemo, useState } from "react";

import { DEFAULT_PLACES_RADIUS_M, type PlaceAlongRoute, type PlaceCategory } from "./place-data";

/** The radius choices offered on the route page, in metres. */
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
 * Answers already fetched this visit, by request path: switching a kind of place off and on again, or coming back
 * to a route, doesn't ask again. Nothing is kept between visits (preferences wait for accounts).
 */
const placesByPath = new Map<string, PlaceAlongRoute[]>();

function placesPath(slug: string, radiusM: number, category: PlaceCategory): string {
  return `/api/routes/${encodeURIComponent(slug)}/places?radius=${radiusM}&categories=${category}`;
}

async function fetchPlaces(path: string, signal: AbortSignal): Promise<PlaceAlongRoute[]> {
  const response = await fetch(path, { signal });
  if (!response.ok) throw new Error(`Couldn't load ${path} (${response.status})`);
  return ((await response.json()) as { places: PlaceAlongRoute[] }).places;
}

/**
 * The places along a route, fetched on demand: one request per kind of place switched on, each cached (in this
 * visit, by the browser and by the Worker), so the D1 reads behind each lookup are paid for once (PLAN 1.14).
 */
export function usePlacesAlongRoute(slug: string): PlacesAlongRoute {
  const [radiusM, setRadiusM] = useState<number>(DEFAULT_PLACES_RADIUS_M);
  const [shownCategories, setShownCategories] = useState<ReadonlySet<PlaceCategory>>(new Set());
  const [arrived, setArrived] = useState<Record<string, PlaceAlongRoute[]>>({});
  const placesFor = (path: string) => arrived[path] ?? placesByPath.get(path);

  const paths = useMemo(
    () => [...shownCategories].map((category) => placesPath(slug, radiusM, category)),
    [slug, radiusM, shownCategories],
  );

  useEffect(() => {
    const request = new AbortController();
    for (const path of paths.filter((wanted) => !placesByPath.has(wanted))) {
      fetchPlaces(path, request.signal)
        .then((places) => {
          placesByPath.set(path, places);
          setArrived((earlier) => ({ ...earlier, [path]: places }));
        })
        .catch((error: unknown) => {
          if (!request.signal.aborted) console.warn(error);
        });
    }
    return () => request.abort();
  }, [paths]);

  const places = useMemo(() => {
    if (paths.length === 0) return null;
    const loaded = paths.flatMap((path) => arrived[path] ?? placesByPath.get(path) ?? []);
    return loaded.toSorted((a, b) => a.kmAlongRoute - b.kmAlongRoute);
  }, [paths, arrived]);

  function toggleCategory(category: PlaceCategory) {
    setShownCategories((shown) => {
      const next = new Set(shown);
      if (next.has(category)) next.delete(category);
      else next.add(category);
      return next;
    });
  }

  return {
    radiusM,
    setRadiusM,
    shownCategories,
    toggleCategory,
    places,
    isLoading: paths.some((path) => placesFor(path) === undefined),
  };
}
