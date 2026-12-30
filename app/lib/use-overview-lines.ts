import { useMemo } from "react";

import type { BoundingBox, RouteLines, RouteSummary } from "./route-data";
import { linesOfRoutes, type OverviewLines, overviewFilePath } from "./route-overview";
import { useApiJson } from "./use-api-json";

/**
 * Some routes' lines, picked out of the browsing overview's lines file: one request, which browsers keep for good,
 * rather than one per route. Null until the file arrives, and if it can't (or there's no overview yet).
 */
export function useOverviewLinesOf(
  linesFile: string | null,
  routes: readonly Pick<RouteSummary, "slug">[],
): RouteLines | null {
  const overviewLines = useApiJson<OverviewLines>(linesFile && overviewFilePath(linesFile)).data;
  return useMemo(() => (overviewLines ? linesOfRoutes(overviewLines, routes) : null), [overviewLines, routes]);
}

/** The smallest box holding all these routes, or undefined if there are none. */
export function boundsAroundRoutes(routes: readonly Pick<RouteSummary, "bbox">[]): BoundingBox | undefined {
  if (routes.length === 0) return undefined;
  return routes.reduce<BoundingBox>(
    ([west, south, east, north], { bbox }) => [
      Math.min(west, bbox[0]),
      Math.min(south, bbox[1]),
      Math.max(east, bbox[2]),
      Math.max(north, bbox[3]),
    ],
    routes[0].bbox,
  );
}
