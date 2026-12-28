import { useMemo, useState } from "react";

import {
  DEFAULT_PLACES_RADIUS_M,
  type PlaceAlongRoute,
  type PlaceCategory,
  PLACES_TO_STAY,
  USEFUL_STOPS,
} from "./place-data";
import { useApiJson } from "./use-api-json";

/** The radius choices offered on the route page, in metres. */
export const PLACES_RADIUS_CHOICES_M = [1000, DEFAULT_PLACES_RADIUS_M, 5000] as const;

export type PlaceToStay = (typeof PLACES_TO_STAY)[number];

export interface PlacesAlongRoute {
  radiusM: number;
  setRadiusM: (radiusM: number) => void;
  /** Which kinds of places to stay are shown. All of them to start with. */
  shownPlacesToStay: ReadonlySet<PlaceToStay>;
  togglePlaceToStay: (category: PlaceToStay) => void;
  /** Whether water, shops, pubs, cafés and stations are shown too. Off to start with. */
  showsUsefulStops: boolean;
  setShowsUsefulStops: (shows: boolean) => void;
  /** The places to show, in the order you reach them. Null until the first answer arrives. */
  places: PlaceAlongRoute[] | null;
  isLoading: boolean;
}

/**
 * The places along a route and the choices that filter them. Every kind of place to stay is always fetched
 * (and useful stops when they're on), so turning one kind on or off doesn't wait for the network.
 */
export function usePlacesAlongRoute(slug: string): PlacesAlongRoute {
  const [radiusM, setRadiusM] = useState<number>(DEFAULT_PLACES_RADIUS_M);
  const [shownPlacesToStay, setShownPlacesToStay] = useState<ReadonlySet<PlaceToStay>>(new Set(PLACES_TO_STAY));
  const [showsUsefulStops, setShowsUsefulStops] = useState(false);

  const fetchedCategories: PlaceCategory[] = showsUsefulStops
    ? [...PLACES_TO_STAY, ...USEFUL_STOPS]
    : [...PLACES_TO_STAY];
  const routePlacesPath = `/api/routes/${encodeURIComponent(slug)}/places`;
  const path = `${routePlacesPath}?radius=${radiusM}&categories=${fetchedCategories.join(",")}`;
  const fetched = useApiJson<{ places: PlaceAlongRoute[] }>(path);
  // While another route's places load (moving to a stage, say), show none rather than the last route's.
  const data = fetched.dataPath?.startsWith(`${routePlacesPath}?`) ? fetched.data : null;
  const { isLoading } = fetched;

  const places = useMemo(() => {
    const isShown = (category: PlaceCategory) =>
      shownPlacesToStay.has(category as PlaceToStay) ||
      (showsUsefulStops && (USEFUL_STOPS as readonly PlaceCategory[]).includes(category));
    return data?.places.filter((place) => isShown(place.category)) ?? null;
  }, [data, shownPlacesToStay, showsUsefulStops]);

  function togglePlaceToStay(category: PlaceToStay) {
    setShownPlacesToStay((shown) => {
      const next = new Set(shown);
      if (next.has(category)) next.delete(category);
      else next.add(category);
      return next;
    });
  }

  return {
    radiusM,
    setRadiusM,
    shownPlacesToStay,
    togglePlaceToStay,
    showsUsefulStops,
    setShowsUsefulStops,
    places,
    isLoading,
  };
}
