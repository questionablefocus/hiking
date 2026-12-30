import { useCallback, useEffect, useState, useSyncExternalStore } from "react";

import type { PlaceAlongRoute } from "./place-data";

/**
 * Answers already fetched this visit, by request path: asking again (a kind switched off and on, a night's stop
 * dragged back, a night scrolled back into view, a return to a route) costs nothing. Nothing is kept between visits.
 */
let placesByPath: ReadonlyMap<string, PlaceAlongRoute[]> = new Map();
/** Paths being fetched now, so a path asked for again before its answer arrives isn't fetched twice. */
const pathsInFlight = new Set<string>();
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
async function lookUpPlaces(path: string): Promise<void> {
  pathsInFlight.add(path);
  try {
    const places = await fetchPlaces(path);
    placesByPath = new Map(placesByPath).set(path, places);
    for (const notify of arrivalListeners) notify();
  } finally {
    pathsInFlight.delete(path);
  }
}

export interface PlacesLookups {
  /** The places for any path fetched this visit, asked for now or not. Changes identity when an answer arrives. */
  placesFor: (path: string) => PlaceAlongRoute[] | undefined;
  /** Whether a path asked for is still on its way. */
  isLoading: boolean;
  /** Whether a lookup failed. It's tried again when it's next asked for. */
  hasFailed: boolean;
}

/**
 * Fetches places-API paths (one kind of place each) that haven't been fetched this visit, and gives back what's
 * arrived. Each answer is also cached by the browser and the Worker, so the D1 reads behind it are paid once.
 */
export function usePlacesLookups(paths: string[]): PlacesLookups {
  const fetched = useSyncExternalStore(subscribeToArrivals, placesFetchedSoFar, placesFetchedSoFar);
  const placesFor = useCallback((path: string) => fetched.get(path), [fetched]);
  // Failures count only for the paths asked for when they failed: a new set of paths tries them again.
  const [failures, setFailures] = useState<{ pathsKey: string; paths: ReadonlySet<string> } | null>(null);
  const pathsKey = paths.join("\n");

  useEffect(() => {
    const wanted = pathsKey.split("\n").filter((path) => path && !placesByPath.has(path) && !pathsInFlight.has(path));
    for (const path of wanted) {
      lookUpPlaces(path).catch((error: unknown) => {
        console.warn(error);
        setFailures((earlier) => ({
          pathsKey,
          paths: new Set([...(earlier?.pathsKey === pathsKey ? earlier.paths : []), path]),
        }));
      });
    }
  }, [pathsKey]);

  const failed = failures?.pathsKey === pathsKey ? failures.paths : new Set<string>();
  const isPending = (path: string) => placesFor(path) === undefined && !failed.has(path);
  return {
    placesFor,
    isLoading: paths.some(isPending),
    hasFailed: paths.some((path) => failed.has(path)),
  };
}
