import { useEffect, useState } from "react";

import type { RouteGeometry, RouteLines, RouteSummary } from "./route-data";

/** Geometry requests by slug, kept for the session so panning back over a route doesn't fetch it again. */
const geometryRequests = new Map<string, Promise<RouteGeometry>>();

export function fetchRouteGeometry(slug: string): Promise<RouteGeometry> {
  let request = geometryRequests.get(slug);
  if (!request) {
    request = fetch(`/api/routes/${encodeURIComponent(slug)}/geometry`).then((response) => {
      if (!response.ok) throw new Error(`Couldn't load the line for ${slug} (${response.status})`);
      return response.json<RouteGeometry>();
    });
    request.catch(() => geometryRequests.delete(slug));
    geometryRequests.set(slug, request);
  }
  return request;
}

async function loadRouteLines(routes: RouteSummary[]): Promise<RouteLines> {
  const geometries = await Promise.allSettled(routes.map((route) => fetchRouteGeometry(route.slug)));
  return {
    type: "FeatureCollection",
    features: geometries.flatMap((geometry, index) =>
      geometry.status === "fulfilled"
        ? [{ ...geometry.value, properties: { slug: routes[index].slug, name: routes[index].name } }]
        : [],
    ),
  };
}

/** The lines of these routes, for the map. Null until the first set has loaded. Lines that fail to load are left out. */
export function useRouteLines(routes: RouteSummary[]): RouteLines | null {
  const [routeLines, setRouteLines] = useState<RouteLines | null>(null);

  useEffect(() => {
    let isCurrent = true;
    loadRouteLines(routes).then((lines) => {
      if (isCurrent) setRouteLines(lines);
    });
    return () => {
      isCurrent = false;
    };
  }, [routes]);

  return routeLines;
}
