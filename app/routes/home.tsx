import { useLoaderData, useNavigate, useNavigation } from "react-router";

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
import { useSearchParamUpdater } from "~/lib/use-search-param-updater";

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
 * Main routes in the map view, or matching a name search anywhere, narrowed by the filters.
 * A search ignores the map view, so a route can be found without first finding it on the map.
 */
export async function loader({ request }: Route.LoaderArgs) {
  const filters = filtersFrom(new URL(request.url).searchParams);
  const isNameSearch = Boolean(filters.nameQuery);
  const routes = await listRoutes({ ...filters, kind: "route", bbox: isNameSearch ? undefined : filters.bbox });
  return { routes, isNameSearch };
}

function bboxParam(bbox: BoundingBox): string {
  return bbox.map((degrees) => degrees.toFixed(3)).join(",");
}

function ResultsSummary({ count, isNameSearch }: { count: number; isNameSearch: boolean }) {
  const noun = count === 1 ? "route" : "routes";
  const where = isNameSearch ? "matching your search" : "in this area";
  const text =
    count === 0
      ? `No routes ${where}. Try ${isNameSearch ? "another name" : "zooming out"} or changing the filters.`
      : `${count >= DEFAULT_ROUTE_LIST_LIMIT ? `The first ${count}` : count} ${noun} ${where}`;
  return (
    <output aria-live="polite" className="block px-4 pb-2 text-sm text-stone-700">
      {text}
    </output>
  );
}

export default function Home() {
  const { routes, isNameSearch } = useLoaderData<typeof loader>();
  const navigate = useNavigate();
  const isLoading = useNavigation().state === "loading";
  const updateSearchParams = useSearchParamUpdater();
  const routeLines = useRouteLines(routes);

  return (
    <div className="flex h-dvh flex-col">
      <AppHeader />
      <div className="relative flex min-h-0 flex-1">
        <RoutePanel>
          <RouteSearchForm />
          <div aria-busy={isLoading} className={isLoading ? "opacity-60 transition-opacity" : undefined}>
            <ResultsSummary count={routes.length} isNameSearch={isNameSearch} />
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
            onViewChange={(bbox) => updateSearchParams({ bbox: bboxParam(bbox) })}
            onRouteSelect={(slug) => navigate(`/routes/${slug}`)}
          />
        </main>
      </div>
    </div>
  );
}
