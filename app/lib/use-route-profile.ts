import { useEffect, useState } from "react";

import { createRouteLocator, type RouteLocator } from "./route-measure";
import { fetchRouteGeometry } from "./use-route-lines";
import type { ElevationProfile } from "./walking-time";

export interface RouteProfile {
  profile: ElevationProfile;
  /** Null if the line and profile don't match, in which case the chart and map can't be linked. */
  locator: RouteLocator | null;
}

async function fetchRouteProfile(slug: string): Promise<ElevationProfile> {
  const response = await fetch(`/api/routes/${encodeURIComponent(slug)}/profile`);
  if (!response.ok) throw new Error(`Couldn't load the elevation profile of ${slug} (${response.status})`);
  return (await response.json()) as ElevationProfile;
}

/** A route's elevation profile and a locator linking it to the route's line. Null while loading or if it fails. */
export function useRouteProfile(slug: string): RouteProfile | null {
  const [routeProfile, setRouteProfile] = useState<{ slug: string; value: RouteProfile } | null>(null);

  useEffect(() => {
    let isCurrent = true;
    Promise.all([fetchRouteProfile(slug), fetchRouteGeometry(slug)])
      .then(([profile, geometry]) => {
        if (isCurrent) setRouteProfile({ slug, value: { profile, locator: createRouteLocator(geometry, profile) } });
      })
      .catch((error: unknown) => console.warn(error));
    return () => {
      isCurrent = false;
    };
  }, [slug]);

  return routeProfile?.slug === slug ? routeProfile.value : null;
}
