import type { BoundingBox, RouteSummary } from "./route-data";
import { useApiJson } from "./use-api-json";

/** The query for `GET /api/routes`: the page's filters plus the map view, rounded so tiny pans don't refetch. */
export function routesInViewQuery(searchParams: URLSearchParams, bbox: BoundingBox): string {
  const params = new URLSearchParams(searchParams);
  params.set("bbox", bbox.map((degrees) => degrees.toFixed(3)).join(","));
  return params.toString();
}

/** Main routes in the map view, fetched whenever the query changes. Null until the first list arrives. */
export function useRoutesInView(query: string | null): { routes: RouteSummary[] | null; isLoading: boolean } {
  const { data, isLoading } = useApiJson<{ routes: RouteSummary[] }>(query === null ? null : `/api/routes?${query}`);
  return { routes: data?.routes ?? null, isLoading };
}
