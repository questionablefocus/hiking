import { useEffect, useState } from "react";

import type { BoundingBox, RouteSummary } from "./route-data";

/** The query for `GET /api/routes`: the page's filters plus the map view, rounded so tiny pans don't refetch. */
export function routesInViewQuery(searchParams: URLSearchParams, bbox: BoundingBox): string {
  const params = new URLSearchParams(searchParams);
  params.set("bbox", bbox.map((degrees) => degrees.toFixed(3)).join(","));
  return params.toString();
}

/**
 * Main routes in the map view, fetched from the API whenever the query changes. This is a plain fetch rather
 * than a navigation, so a map that finishes moving can never cancel the visitor's click through to a route.
 * Keeps the last list while a new one loads, and if loading fails. Null until the first list arrives.
 */
export function useRoutesInView(query: string | null): { routes: RouteSummary[] | null; isLoading: boolean } {
  const [routes, setRoutes] = useState<RouteSummary[] | null>(null);
  const [settledQuery, setSettledQuery] = useState<string | null>(null);

  useEffect(() => {
    if (query === null) return;
    const request = new AbortController();
    fetch(`/api/routes?${query}`, { signal: request.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error(`Couldn't list routes (${response.status})`);
        const body = (await response.json()) as { routes: RouteSummary[] };
        setRoutes(body.routes);
      })
      .catch((error: unknown) => {
        if (!request.signal.aborted) console.warn(error);
      })
      .finally(() => {
        if (!request.signal.aborted) setSettledQuery(query);
      });
    return () => request.abort();
  }, [query]);

  return { routes, isLoading: query !== null && query !== settledQuery };
}
