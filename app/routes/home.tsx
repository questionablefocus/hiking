import { useState } from "react";
import {
  data,
  type ShouldRevalidateFunctionArgs,
  useLoaderData,
  useNavigate,
  useNavigation,
  useSearchParams,
} from "react-router";

import { AppHeader } from "~/components/AppHeader";
import { DataSourcesFooter } from "~/components/DataSourcesFooter";
import { ElevationCredit } from "~/components/ElevationCredit";
import { HikingMap } from "~/components/HikingMap";
import { MAP_PAGE_BODY_CLASS_NAME, MAP_PAGE_CLASS_NAME, MAP_PANE_CLASS_NAME } from "~/components/map-page-layout";
import { RouteList } from "~/components/RouteList";
import { RoutePanel } from "~/components/RoutePanel";
import { RouteSearchForm } from "~/components/RouteSearchForm";
import type { BoundingBox } from "~/lib/route-data";
import { browseCriteriaFrom, browseRoutes, listedRoutesOf, ROUTES_PER_PAGE } from "~/lib/route-overview";
import { loadCurrentOverview } from "~/lib/route-overview.server";
import { hasLoadedOverviewRoutes, type ResultsScope, useOverviewBrowsing } from "~/lib/use-overview-browsing";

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

/**
 * The first page of main routes matching the search and filters, anywhere, from the browsing overview (no D1
 * reads). Once its JavaScript has loaded, the page browses every route in the browser (useOverviewBrowsing). No
 * overview files means the routes import hasn't written an overview yet: the page says so instead of failing.
 */
export async function loader({ request }: Route.LoaderArgs) {
  const overview = await loadCurrentOverview();
  const criteria = browseCriteriaFrom(new URL(request.url).searchParams);
  const matching = overview ? browseRoutes(overview.routes, criteria) : [];
  const firstPage = matching.slice(0, ROUTES_PER_PAGE);
  return data(
    {
      overviewFiles: overview?.files ?? null,
      firstPage: listedRoutesOf(firstPage, criteria.nameQuery),
      matchingCount: matching.length,
    },
    // Without an overview the page only says the routes aren't ready: never keep that in the page cache.
    { headers: overview ? {} : { "Cache-Control": "no-store" } },
  );
}

export function headers({ loaderHeaders }: Route.HeadersArgs): Headers {
  return loaderHeaders;
}

/** Once every route has arrived, a change of search or filters is worked out in the browser, with no request. */
export function shouldRevalidate({ currentUrl, nextUrl, defaultShouldRevalidate }: ShouldRevalidateFunctionArgs) {
  const isSearchChange = currentUrl.pathname === nextUrl.pathname && currentUrl.search !== nextUrl.search;
  return isSearchChange && hasLoadedOverviewRoutes() ? false : defaultShouldRevalidate;
}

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

function ShowMoreButton({ remaining, onShowMore }: { remaining: number; onShowMore: () => void }) {
  return (
    <div className="px-4 py-3">
      <button
        type="button"
        onClick={onShowMore}
        className="flex min-h-11 w-full items-center justify-center rounded-lg border border-stone-300 px-3 text-sm font-semibold text-stone-800 hover:bg-stone-100"
      >
        {`Show ${Math.min(ROUTES_PER_PAGE, remaining)} more of ${remaining}`}
      </button>
    </div>
  );
}

export default function Home() {
  const serverRendered = useLoaderData<typeof loader>();
  const [searchParams] = useSearchParams();
  const [mapView, setMapView] = useState<BoundingBox | null>(null);
  const browsing = useOverviewBrowsing(serverRendered, searchParams, mapView);
  const isLoading = useNavigation().state === "loading";
  const navigate = useNavigate();

  return (
    <div className={MAP_PAGE_CLASS_NAME}>
      <AppHeader />
      <div className={MAP_PAGE_BODY_CLASS_NAME}>
        <RoutePanel>
          <RouteSearchForm />
          <div aria-busy={isLoading} className={isLoading ? "opacity-60 transition-opacity" : undefined}>
            {serverRendered.overviewFiles ? (
              <ResultsSummary count={browsing.totalCount} scope={browsing.scope} />
            ) : (
              <NoOverviewYet />
            )}
            <RouteList routes={browsing.routes} />
            {browsing.showMore && (
              <ShowMoreButton remaining={browsing.totalCount - browsing.routes.length} onShowMore={browsing.showMore} />
            )}
          </div>
          <div className="px-4 py-3">
            <ElevationCredit />
          </div>
          <DataSourcesFooter />
        </RoutePanel>
        <main className={MAP_PANE_CLASS_NAME}>
          <HikingMap
            routeLines={browsing.lines}
            onViewChange={setMapView}
            onRouteSelect={(slug) => navigate(`/routes/${slug}`)}
          />
        </main>
      </div>
    </div>
  );
}
