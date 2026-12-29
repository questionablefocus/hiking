import { useCallback, useEffect, useState } from "react";

import type { PlaceAlongRoute } from "./place-data";

/**
 * Answers already fetched this visit, by request path: asking again (a kind switched off and on, a night's stop
 * dragged back, a return to a route) costs nothing. Nothing is kept between visits.
 */
const placesByPath = new Map<string, PlaceAlongRoute[]>();

async function fetchPlaces(path: string, signal: AbortSignal): Promise<PlaceAlongRoute[]> {
  const response = await fetch(path, { signal });
  if (!response.ok) throw new Error(`Couldn't load ${path} (${response.status})`);
  return ((await response.json()) as { places: PlaceAlongRoute[] }).places;
}

export interface PlacesLookups {
  /** The places for a path, once they've arrived. Changes identity only when something new arrives. */
  placesFor: (path: string) => PlaceAlongRoute[] | undefined;
  isLoading: boolean;
  /** Whether a lookup failed. It's tried again when it's next asked for. */
  hasFailed: boolean;
}

/**
 * Fetches places-API paths (one kind of place each) that haven't been fetched this visit, and gives back what's
 * arrived. Each answer is also cached by the browser and the Worker, so the D1 reads behind it are paid once.
 */
export function usePlacesLookups(paths: string[]): PlacesLookups {
  const [arrived, setArrived] = useState<Record<string, PlaceAlongRoute[]>>({});
  // Failures count only for the paths asked for when they failed: a new set of paths tries them again.
  const [failures, setFailures] = useState<{ pathsKey: string; paths: ReadonlySet<string> } | null>(null);
  const placesFor = useCallback((path: string) => arrived[path] ?? placesByPath.get(path), [arrived]);
  const pathsKey = paths.join("\n");

  useEffect(() => {
    const request = new AbortController();
    const wanted = pathsKey.split("\n").filter((path) => path && !placesByPath.has(path));
    for (const path of wanted) {
      fetchPlaces(path, request.signal)
        .then((places) => {
          placesByPath.set(path, places);
          setArrived((earlier) => ({ ...earlier, [path]: places }));
        })
        .catch((error: unknown) => {
          if (request.signal.aborted) return;
          console.warn(error);
          setFailures((earlier) => ({
            pathsKey,
            paths: new Set([...(earlier?.pathsKey === pathsKey ? earlier.paths : []), path]),
          }));
        });
    }
    return () => request.abort();
  }, [pathsKey]);

  const failed = failures?.pathsKey === pathsKey ? failures.paths : new Set<string>();
  const isPending = (path: string) => placesFor(path) === undefined && !failed.has(path);
  return {
    placesFor,
    isLoading: paths.some(isPending),
    hasFailed: paths.some((path) => failed.has(path)),
  };
}
