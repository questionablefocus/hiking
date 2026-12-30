import { useMemo } from "react";

import type { RouteLines, RouteSummary } from "./route-data";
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
