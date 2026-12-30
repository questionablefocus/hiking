import { useMemo, useState } from "react";
import { useLoaderData, useNavigate, useNavigation, useSearchParams } from "react-router";

import { AppHeader } from "~/components/AppHeader";
import { DataSourcesFooter } from "~/components/DataSourcesFooter";
import { ElevationCredit } from "~/components/ElevationCredit";
import { HikingMap } from "~/components/HikingMap";
import { RouteList } from "~/components/RouteList";
import { RoutePanel } from "~/components/RoutePanel";
import { RouteSearchForm } from "~/components/RouteSearchForm";
import type { BoundingBox } from "~/lib/route-data";
import { InvalidRouteFilter, routeFiltersFromSearchParams } from "~/lib/route-filters";
import {
  type BrowseCriteria,
  browseRoutes,
  type OverviewLines,
  type OverviewRoute,
  overviewFilePath,
  ROUTES_PER_PAGE,
  routeSummaryOf,
} from "~/lib/route-overview";
import { currentOverviewFiles, readOverviewRoutes } from "~/lib/route-overview.server";
import { useApiJson } from "~/lib/use-api-json";

import type { Route } from "./+types/home";

export function meta(): Route.MetaDescriptors {
  return [
    { title: "Hiking: find and plan hikes" },
    {
      name: "description",
      content: "Find official, named hiking routes and plan multi-day trips, with places to stay along the way.",
    },
  ];
}

/** Filters from the query string. Malformed ones are ignored rather than failing the page. */
function criteriaFrom(searchParams: URLSearchParams): BrowseCriteria {
  try {
    const { nameQuery, minDistanceM, maxDistanceM, maxAscentM, roundtrip, network } =
      routeFiltersFromSearchParams(searchParams);
    return { nameQuery, minDistanceM, maxDistanceM, maxAscentM, roundtrip, network };
  } catch (error) {
    if (error instanceof InvalidRouteFilter) return {};
    throw error;
  }
}

/**
 * The first page of main routes matching the search and filters, anywhere, from the browsing overview (no D1
 * reads). Once its JavaScript has loaded, the page fetches every route's summary and line once and narrows the list
 * to the map view in the browser, unless it's showing a name search, which covers everywhere. Null overview files
 * mean the routes import hasn't written an overview yet: the page says so instead of failing.
 */
export async function loader({ request }: Route.LoaderArgs) {
  const criteria = criteriaFrom(new URL(request.url).searchParams);
  const overviewFiles = await currentOverviewFiles();
  const matching = overviewFiles ? browseRoutes(await readOverviewRoutes(overviewFiles), criteria) : [];
  return {
    overviewFiles,
    firstPage: matching.slice(0, ROUTES_PER_PAGE).map(routeSummaryOf),
    matchingCount: matching.length,
    isNameSearch: Boolean(criteria.nameQuery),
  };
}

type ResultsScope = "search" | "view" | "everywhere";

const RESULTS_SCOPE_TEXT: Record<ResultsScope, { where: string; ifNone: string }> = {
  search: { where: " matching your search", ifNone: "No routes match your search. Try another name or other filters." },
  view: { where: " in this area", ifNone: "No routes in this area. Try zooming out or other filters." },
  everywhere: { where: "", ifNone: "No routes match these filters." },
};

function ResultsSummary({ count, scope }: { count: number; scope: ResultsScope }) {
  const { where, ifNone } = RESULTS_SCOPE_TEXT[scope];
  return (
    <output aria-live="polite" className="block px-4 pb-2 text-sm text-stone-700">
      {count === 0 ? ifNone : `${count} ${count === 1 ? "route" : "routes"}${where}`}
    </output>
  );
}

function NoOverviewYet() {
  return (
    <p className="mx-4 mb-3 rounded-md bg-amber-50 p-3 text-sm text-amber-900">
      The routes aren't ready to browse yet: they're added after the next routes import. Please try again later.
    </p>
  );
}

export default function Home() {
  const { overviewFiles, firstPage, matchingCount, isNameSearch } = useLoaderData<typeof loader>();
  const [searchParams] = useSearchParams();
  const [mapView, setMapView] = useState<BoundingBox | null>(null);
  const overviewRoutes = useApiJson<OverviewRoute[]>(overviewFiles && overviewFilePath(overviewFiles.routes)).data;
  const overviewLines = useApiJson<OverviewLines>(overviewFiles && overviewFilePath(overviewFiles.lines)).data;
  const criteria = useMemo(() => criteriaFrom(searchParams), [searchParams]);
  const browsedInView = !isNameSearch && mapView !== null;
  const matching = useMemo(
    () =>
      overviewRoutes ? browseRoutes(overviewRoutes, { ...criteria, bbox: browsedInView ? mapView : undefined }) : null,
    [overviewRoutes, criteria, browsedInView, mapView],
  );
  const [pagesShown, setPagesShown] = useState({ forSearch: searchParams.toString(), pages: 1 });
  const pages = pagesShown.forSearch === searchParams.toString() ? pagesShown.pages : 1;
  const shownCount = ROUTES_PER_PAGE * pages;
  const routes = matching ? matching.slice(0, shownCount).map(routeSummaryOf) : firstPage;
  const totalCount = matching ? matching.length : matchingCount;
  const isLoading = useNavigation().state === "loading";
  const navigate = useNavigate();

  return (
    <div className="flex h-dvh flex-col">
      <AppHeader />
      <div className="relative flex min-h-0 flex-1">
        <RoutePanel>
          <RouteSearchForm />
          <div aria-busy={isLoading} className={isLoading ? "opacity-60 transition-opacity" : undefined}>
            {overviewFiles ? (
              <ResultsSummary
                count={totalCount}
                scope={isNameSearch ? "search" : matching && browsedInView ? "view" : "everywhere"}
              />
            ) : (
              <NoOverviewYet />
            )}
            <RouteList routes={routes} />
            {totalCount > routes.length && (
              <div className="px-4 py-3">
                <button
                  type="button"
                  onClick={() => setPagesShown({ forSearch: searchParams.toString(), pages: pages + 1 })}
                  className="flex min-h-11 w-full items-center justify-center rounded-lg border border-stone-300 px-3 text-sm font-semibold text-stone-800 hover:bg-stone-100"
                >
                  {`Show ${Math.min(ROUTES_PER_PAGE, totalCount - routes.length)} more of ${totalCount - routes.length}`}
                </button>
              </div>
            )}
          </div>
          <div className="px-4 py-3">
            <ElevationCredit />
          </div>
          <DataSourcesFooter />
        </RoutePanel>
        <main className="relative min-w-0 flex-1">
          <HikingMap
            routeLines={overviewLines}
            onViewChange={setMapView}
            onRouteSelect={(slug) => navigate(`/routes/${slug}`)}
          />
        </main>
      </div>
    </div>
  );
}
