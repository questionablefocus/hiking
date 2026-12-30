import { useEffect, useMemo, useState } from "react";

import type { BoundingBox, ListedRoute, RouteLines } from "./route-data";
import {
  browseCriteriaFrom,
  browseRoutes,
  linesOfRoutes,
  type OverviewFiles,
  type OverviewLines,
  type OverviewRoute,
  overviewFilePath,
  ROUTES_PER_PAGE,
  listedRoutesOf,
  routesInView,
} from "./route-overview";
import { useApiJson } from "./use-api-json";

export type ResultsScope = "search" | "view" | "everywhere";

/** Whether this visit has every route's summary, so filtering needs nothing from the server. */
let hasOverviewRoutes = false;

export function hasLoadedOverviewRoutes(): boolean {
  return hasOverviewRoutes;
}

/** What the server rendered: the first page of matching routes and how many match, until the overview arrives. */
export interface ServerRenderedResults {
  overviewFiles: OverviewFiles | null;
  firstPage: ListedRoute[];
  matchingCount: number;
}

export interface OverviewBrowsing {
  routes: ListedRoute[];
  totalCount: number;
  scope: ResultsScope;
  /** The lines of the routes matching the search and filters (wherever they are), for the map. */
  lines: RouteLines | null;
  /** Shows the next page, once there's more to show and every route has arrived. */
  showMore: (() => void) | null;
}

function viewKey(view: BoundingBox | null): string {
  return view ? view.map((degrees) => degrees.toFixed(2)).join(",") : "";
}

/**
 * Browsing every main route in the browser: fetches the overview's two files once, then filters, sorts and pages
 * them by the query string's search and filters, and (unless it's a name search, which covers everywhere) the map
 * view. Until they arrive, it shows what the server rendered.
 */
export function useOverviewBrowsing(
  { overviewFiles, firstPage, matchingCount }: ServerRenderedResults,
  searchParams: URLSearchParams,
  mapView: BoundingBox | null,
): OverviewBrowsing {
  const overviewRoutes = useApiJson<OverviewRoute[]>(overviewFiles && overviewFilePath(overviewFiles.routes)).data;
  const overviewLines = useApiJson<OverviewLines>(overviewFiles && overviewFilePath(overviewFiles.lines)).data;
  useEffect(() => {
    if (overviewRoutes) hasOverviewRoutes = true;
  }, [overviewRoutes]);

  const criteria = useMemo(() => browseCriteriaFrom(searchParams), [searchParams]);
  const isNameSearch = Boolean(criteria.nameQuery);
  const browsedView = isNameSearch ? null : mapView;
  const matchingAnywhere = useMemo(
    () => (overviewRoutes ? browseRoutes(overviewRoutes, criteria) : null),
    [overviewRoutes, criteria],
  );
  const matching = useMemo(
    () => (matchingAnywhere && browsedView ? routesInView(matchingAnywhere, browsedView) : matchingAnywhere),
    [matchingAnywhere, browsedView],
  );
  const lines = useMemo(
    () => (overviewLines && matchingAnywhere ? linesOfRoutes(overviewLines, matchingAnywhere) : null),
    [overviewLines, matchingAnywhere],
  );

  // Back to the first page whenever the search, the filters or the view change.
  const pagingKey = `${searchParams.toString()}|${viewKey(browsedView)}`;
  const [paging, setPaging] = useState({ key: pagingKey, pages: 1 });
  const pages = paging.key === pagingKey ? paging.pages : 1;
  const listed = useMemo(
    () => (matching ? listedRoutesOf(matching.slice(0, pages * ROUTES_PER_PAGE), criteria.nameQuery) : null),
    [matching, pages, criteria.nameQuery],
  );
  const routes = listed ?? firstPage;

  return {
    routes,
    totalCount: matching ? matching.length : matchingCount,
    scope: isNameSearch ? "search" : matching && browsedView ? "view" : "everywhere",
    lines,
    showMore:
      matching && matching.length > routes.length ? () => setPaging({ key: pagingKey, pages: pages + 1 }) : null,
  };
}
