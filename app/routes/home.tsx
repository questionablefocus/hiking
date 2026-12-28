import { useState } from "react";
import { useLoaderData, useNavigate, useNavigation, useSearchParams } from "react-router";

import { AppHeader } from "~/components/AppHeader";
import { DataSourcesFooter } from "~/components/DataSourcesFooter";
import { ElevationCredit } from "~/components/ElevationCredit";
import { HikingMap } from "~/components/HikingMap";
import { RouteList } from "~/components/RouteList";
import { RoutePanel } from "~/components/RoutePanel";
import { RouteSearchForm } from "~/components/RouteSearchForm";
import { type BoundingBox, DEFAULT_ROUTE_LIST_LIMIT } from "~/lib/route-data";
import { InvalidRouteFilter, routeFiltersFromSearchParams } from "~/lib/route-filters";
import { listRoutes, type RouteFilters } from "~/lib/routes.server";
import { useRouteLines } from "~/lib/use-route-lines";
import { routesInViewQuery, useRoutesInView } from "~/lib/use-routes-in-view";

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
function filtersFrom(searchParams: URLSearchParams): RouteFilters {
  try {
    return routeFiltersFromSearchParams(searchParams);
  } catch (error) {
    if (error instanceof InvalidRouteFilter) return {};
    throw error;
  }
}

/**
 * Main routes matching the search and filters in the query string, anywhere. Once the map has loaded, the page
 * narrows the list to the map view (useRoutesInView), unless it's showing a name search: a search covers
 * everywhere, so a route can be found without first finding it on the map.
 */
export async function loader({ request }: Route.LoaderArgs) {
  const filters = filtersFrom(new URL(request.url).searchParams);
  const routes = await listRoutes({ ...filters, kind: "route", bbox: undefined });
  return { routes, isNameSearch: Boolean(filters.nameQuery) };
}

type ResultsScope = "search" | "view" | "everywhere";

const RESULTS_SCOPE_TEXT: Record<ResultsScope, { where: string; ifNone: string }> = {
  search: { where: " matching your search", ifNone: "No routes match your search. Try another name or other filters." },
  view: { where: " in this area", ifNone: "No routes in this area. Try zooming out or other filters." },
  everywhere: { where: "", ifNone: "No routes match these filters." },
};

function ResultsSummary({ count, scope }: { count: number; scope: ResultsScope }) {
  const { where, ifNone } = RESULTS_SCOPE_TEXT[scope];
  const howMany = count >= DEFAULT_ROUTE_LIST_LIMIT ? `The first ${count}` : String(count);
  return (
    <output aria-live="polite" className="block px-4 pb-2 text-sm text-stone-700">
      {count === 0 ? ifNone : `${howMany} ${count === 1 ? "route" : "routes"}${where}`}
    </output>
  );
}

export default function Home() {
  const { routes: matchingRoutes, isNameSearch } = useLoaderData<typeof loader>();
  const [searchParams] = useSearchParams();
  const [mapView, setMapView] = useState<BoundingBox | null>(null);
  const inView = useRoutesInView(mapView && !isNameSearch ? routesInViewQuery(searchParams, mapView) : null);
  const routes = (!isNameSearch && inView.routes) || matchingRoutes;
  const isLoading = useNavigation().state === "loading" || inView.isLoading;
  const navigate = useNavigate();
  const routeLines = useRouteLines(routes);

  return (
    <div className="flex h-dvh flex-col">
      <AppHeader />
      <div className="relative flex min-h-0 flex-1">
        <RoutePanel>
          <RouteSearchForm />
          <div aria-busy={isLoading} className={isLoading ? "opacity-60 transition-opacity" : undefined}>
            <ResultsSummary
              count={routes.length}
              scope={isNameSearch ? "search" : inView.routes ? "view" : "everywhere"}
            />
            <RouteList routes={routes} />
          </div>
          <div className="px-4 py-3">
            <ElevationCredit />
          </div>
          <DataSourcesFooter />
        </RoutePanel>
        <main className="relative min-w-0 flex-1">
          <HikingMap
            routeLines={routeLines}
            onViewChange={setMapView}
            onRouteSelect={(slug) => navigate(`/routes/${slug}`)}
          />
        </main>
      </div>
    </div>
  );
}
