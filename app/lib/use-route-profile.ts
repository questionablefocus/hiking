import { useCallback, useEffect, useState } from "react";

import { createRouteLocator, type RouteLocator } from "./route-measure";
import { fetchRouteGeometry } from "./use-route-lines";
import type { ElevationProfile } from "./walking-time";

export interface RouteProfile {
  profile: ElevationProfile;
  /** Null if the line and profile don't match, in which case the chart and map can't be linked. */
  locator: RouteLocator | null;
}

export interface RouteProfileState {
  profile: RouteProfile | null;
  status: "loading" | "loaded" | "failed";
  retry: () => void;
}

async function fetchRouteProfile(slug: string, signal: AbortSignal): Promise<ElevationProfile> {
  const response = await fetch(`/api/routes/${encodeURIComponent(slug)}/profile`, { signal });
  if (!response.ok) throw new Error(`Couldn't load the elevation profile of ${slug} (${response.status})`);
  return (await response.json()) as ElevationProfile;
}

type LoadedProfile = { key: string; status: "loaded"; value: RouteProfile } | { key: string; status: "failed" };

/** A route's elevation profile and a locator linking it to the route's line, with error state and retry. */
export function useRouteProfile(slug: string): RouteProfileState {
  const [retryCount, setRetryCount] = useState(0);
  const requestKey = `${slug}:${retryCount}`;
  const [result, setResult] = useState<LoadedProfile | null>(null);

  useEffect(() => {
    const request = new AbortController();
    Promise.all([fetchRouteProfile(slug, request.signal), fetchRouteGeometry(slug)])
      .then(([profile, geometry]) => {
        if (request.signal.aborted) return;
        setResult({
          key: requestKey,
          status: "loaded",
          value: { profile, locator: createRouteLocator(geometry, profile) },
        });
      })
      .catch((error: unknown) => {
        if (request.signal.aborted) return;
        console.warn(error);
        setResult({ key: requestKey, status: "failed" });
      });
    return () => request.abort();
  }, [slug, requestKey]);

  const retry = useCallback(() => setRetryCount((count) => count + 1), []);
  if (result?.key === requestKey) {
    return result.status === "loaded"
      ? { profile: result.value, status: "loaded", retry }
      : { profile: null, status: "failed", retry };
  }
  return { profile: null, status: "loading", retry };
}
