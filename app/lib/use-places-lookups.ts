import { useCallback, useEffect, useState, useSyncExternalStore } from "react";

import type { PlaceAlongRoute } from "./place-data";

/**
 * Answers already fetched this visit, by request path: asking again (a kind switched off and on, a night's stop
 * dragged back, a night scrolled back into view, a return to a route) costs nothing. Nothing is kept between visits.
 */
let placesByPath: ReadonlyMap<string, PlaceAlongRoute[]> = new Map();
/** Promises for paths being fetched now, so callers share one in-flight request and all see its outcome. */
const pathsInFlight = new Map<string, Promise<void>>();
/** Told whenever an answer arrives, whichever component asked for it. */
const arrivalListeners = new Set<() => void>();

function subscribeToArrivals(onArrival: () => void): () => void {
  arrivalListeners.add(onArrival);
  return () => arrivalListeners.delete(onArrival);
}

/** Replaced, not changed, when an answer arrives, so components can tell something new has arrived. */
function placesFetchedSoFar(): ReadonlyMap<string, PlaceAlongRoute[]> {
  return placesByPath;
}

async function fetchPlaces(path: string): Promise<PlaceAlongRoute[]> {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`Couldn't load ${path} (${response.status})`);
  return ((await response.json()) as { places: PlaceAlongRoute[] }).places;
}

/**
 * Fetches a path once, keeping its answer for the visit. A lookup is never cancelled when the paths asked for change
 * (a night scrolled past, a kind switched off): its answer is kept for when it's asked for again.
 */
function lookUpPlaces(path: string): Promise<void> {
  let request = pathsInFlight.get(path);
  if (!request) {
    request = fetchPlaces(path)
      .then((places) => {
        placesByPath = new Map(placesByPath).set(path, places);
        for (const notify of arrivalListeners) notify();
      })
      .finally(() => {
        pathsInFlight.delete(path);
      });
    pathsInFlight.set(path, request);
  }
  return request;
}

export interface PlacesLookups {
  /** The places for any path fetched this visit, asked for now or not. Changes identity when an answer arrives. */
  placesFor: (path: string) => PlaceAlongRoute[] | undefined;
  /** Whether a path asked for is still on its way. */
  isLoading: boolean;
  /** Whether a lookup failed. It's tried again when it's next asked for or via `retry`. */
  hasFailed: boolean;
  /** Tries any failed paths again. */
  retry: () => void;
}

/**
 * Fetches places-API paths (one kind of place each) that haven't been fetched this visit, and gives back what's
 * arrived. Each answer is also cached by the browser and the Worker, so the D1 reads behind it are paid once.
 */
export function usePlacesLookups(paths: string[]): PlacesLookups {
  const fetched = useSyncExternalStore(subscribeToArrivals, placesFetchedSoFar, placesFetchedSoFar);
  const placesFor = useCallback((path: string) => fetched.get(path), [fetched]);
  const [retryCount, setRetryCount] = useState(0);
  // Failures count only for the current set of paths and retry attempt: a new set or retry tries them again.
  const [failures, setFailures] = useState<{ key: string; paths: ReadonlySet<string> } | null>(null);
  const pathsKey = paths.join("\n");
  const requestKey = `${retryCount}:${pathsKey}`;

  useEffect(() => {
    let isCurrent = true;
    const wanted = pathsKey.split("\n").filter((path) => path && !placesByPath.has(path));
    for (const path of wanted) {
      lookUpPlaces(path).catch((error: unknown) => {
        if (!isCurrent) return;
        console.warn(error);
        setFailures((earlier) => ({
          key: requestKey,
          paths: new Set([...(earlier?.key === requestKey ? earlier.paths : []), path]),
        }));
      });
    }
    return () => {
      isCurrent = false;
    };
  }, [pathsKey, requestKey]);

  const retry = useCallback(() => setRetryCount((count) => count + 1), []);
  const failed = failures?.key === requestKey ? failures.paths : new Set<string>();
  const isPending = (path: string) => placesFor(path) === undefined && !failed.has(path);
  return {
    placesFor,
    isLoading: paths.some(isPending),
    hasFailed: paths.some((path) => failed.has(path)),
    retry,
  };
}
