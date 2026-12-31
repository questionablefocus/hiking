import { useMemo, useState } from "react";
import { data, Link, useLoaderData } from "react-router";

import { AppHeader } from "~/components/AppHeader";
import { HikingMap } from "~/components/HikingMap";
import { MAP_PAGE_BODY_CLASS_NAME, MAP_PAGE_CLASS_NAME, MAP_PANE_CLASS_NAME } from "~/components/map-page-layout";
import { DataFreshness } from "~/components/route-page/DataFreshness";
import { ElevationProfileChart } from "~/components/route-page/ElevationProfileChart";
import { isBreakdownWorthShowing, LengthShareBreakdown } from "~/components/route-page/LengthShareBreakdown";
import { PlacesAlongRouteSection } from "~/components/route-page/PlacesAlongRoute";
import { RouteActions } from "~/components/route-page/RouteActions";
import { RouteLinks } from "~/components/route-page/RouteLinks";
import { FoldedRouteSection } from "~/components/route-page/RouteSection";
import { RouteKeyFacts, RouteMoreFacts } from "~/components/route-page/RouteStats";
import { StageList } from "~/components/route-page/StageList";
import { RouteList, type WalkingEstimate } from "~/components/RouteList";
import { RoutePanel } from "~/components/RoutePanel";
import { ROUTE_DATA_CACHE_CONTROL } from "~/lib/cache-control";
import { formatDistance, formatHeight, formatMonths, formatWalkingTime } from "~/lib/format";
import { latestImportRunForRoute } from "~/lib/import-runs.server";
import { difficultyLabel, surfaceLabel } from "~/lib/osm-tag-labels";
import { placesStretchesOf } from "~/lib/places-stretches";
import type { ParentLink, RouteDetail, RouteSummary } from "~/lib/route-data";
import { redirectFromOldSlug } from "~/lib/route-not-found.server";
import { findRouteBySlug } from "~/lib/routes.server";
import { usePlacesAlongRoute } from "~/lib/use-places-along-route";
import { useRouteLines } from "~/lib/use-route-lines";
import { type RouteProfile, useRouteProfile } from "~/lib/use-route-profile";
import { isMultiDay, isThruHike, recommendedDays, thruHikeOf } from "~/lib/walking-time";

import type { Route } from "./+types/route";

const NETWORK_LABELS: Record<string, string> = {
  iwn: "International walking route",
  nwn: "National walking route",
  rwn: "Regional walking route",
  lwn: "Local walking route",
};

export async function loader({ params, request }: Route.LoaderArgs) {
  const route = await findRouteBySlug(params.slug);
  if (!route) throw (await redirectFromOldSlug(request, params.slug)) ?? data(null, { status: 404 });
  const routesImport = await latestImportRunForRoute(route.importedAt);
  return data(
    { route, routesImport, pageUrl: new URL(`/routes/${route.slug}`, request.url).href },
    { headers: { "Cache-Control": ROUTE_DATA_CACHE_CONTROL } },
  );
}

/** Only a found route is cacheable; a 404 might be a route that's about to be imported. */
export function headers({ loaderHeaders }: Route.HeadersArgs): Headers {
  return loaderHeaders;
}

function walkingSummary(walkingSeconds: number, thruHikeTimeFactor?: number): string {
  const hours = `about ${formatWalkingTime(walkingSeconds)} of walking`;
  if (isThruHike(walkingSeconds)) {
    return `${formatMonths(thruHikeOf(walkingSeconds, thruHikeTimeFactor).months)} as a thru-hike (${hours})`;
  }
  return isMultiDay(walkingSeconds) ? `${recommendedDays(walkingSeconds)} days (${hours})` : hours;
}

/** One sentence for search results and link previews, in kilometres (the server doesn't know the reader's units). */
function shareDescription(route: RouteDetail): string {
  const routeType = route.roundtrip ? "circular hiking route" : "hiking route";
  const facts = [
    `${formatDistance(route.distanceM, "km")} ${routeType}`,
    route.ascentM === null ? null : `${formatHeight(route.ascentM, "km")} of ascent`,
    route.walkingSeconds === null ? null : walkingSummary(route.walkingSeconds, route.thruHikeTimeFactor),
  ].filter((fact) => fact !== null);
  return `${route.name}: ${facts.join(", ")}. Map, elevation profile, stages and GPX download.`;
}

export function meta({ loaderData }: Route.MetaArgs): Route.MetaDescriptors {
  if (!loaderData) return [{ title: "Route not found · Hiking" }];
  const { route, pageUrl } = loaderData;
  const title = `${route.name} · Hiking`;
  const description = shareDescription(route);
  return [
    { title },
    { name: "description", content: description },
    { property: "og:type", content: "website" },
    { property: "og:site_name", content: "Hiking" },
    { property: "og:title", content: route.name },
    { property: "og:description", content: description },
    { property: "og:url", content: pageUrl },
    { tagName: "link", rel: "canonical", href: pageUrl },
  ];
}

const PARENT_LINK_CLASS = "font-medium text-accent-700 underline underline-offset-2 hover:text-accent-800";

/** "Part of [main route]", or "Part of [main route] › [stage]" for a section inside one of its stages. */
function PartOf({ parent }: { parent: ParentLink }) {
  return (
    <p className="text-sm text-stone-700">
      {"Part of "}
      {parent.parent && (
        <>
          <Link to={`/routes/${parent.parent.slug}`} className={PARENT_LINK_CLASS}>
            {parent.parent.name}
          </Link>
          {" › "}
        </>
      )}
      <Link to={`/routes/${parent.slug}`} className={PARENT_LINK_CLASS}>
        {parent.name}
      </Link>
    </p>
  );
}

function RouteHeading({ route }: { route: RouteDetail }) {
  return (
    <header className="space-y-1">
      <p className="text-sm">
        <Link to="/" className="font-medium text-accent-700 underline underline-offset-2 hover:text-accent-800">
          ← All routes
        </Link>
      </p>
      {route.parent && <PartOf parent={route.parent} />}
      <h2 className="text-2xl font-bold text-stone-900">{route.name}</h2>
      {route.localName && <p className="text-sm text-stone-600">{route.localName}</p>}
      <p className="text-sm text-stone-700">
        {[route.ref, route.network ? NETWORK_LABELS[route.network] : null, route.roundtrip ? "Loop" : null]
          .filter(Boolean)
          .join(" · ")}
      </p>
    </header>
  );
}

function ChildRoutes({
  title,
  routes,
  walkingEstimate,
}: {
  title: string;
  routes: RouteSummary[];
  walkingEstimate: WalkingEstimate;
}) {
  if (routes.length === 0) return null;
  return (
    <section className="-mx-4">
      <RouteList routes={routes} label={title} walkingEstimate={walkingEstimate} />
    </section>
  );
}

function ElevationProfileSection({
  routeProfile,
  highlightDistanceM,
  onHighlight,
}: {
  routeProfile: RouteProfile | null;
  highlightDistanceM: number | null;
  onHighlight: (distanceM: number | null) => void;
}) {
  return (
    <section aria-label="Elevation profile" className="space-y-2">
      <h3 className="font-semibold text-stone-900">Elevation profile</h3>
      {routeProfile ? (
        <ElevationProfileChart
          profile={routeProfile.profile}
          highlightDistanceM={highlightDistanceM}
          onHighlight={onHighlight}
        />
      ) : (
        <div className="h-40 animate-pulse rounded-md bg-stone-100" aria-label="Loading the elevation profile" />
      )}
    </section>
  );
}

/** Whether the route has a difficulty or surface breakdown worth showing. */
function hasTerrainBreakdown(route: RouteDetail): boolean {
  return isBreakdownWorthShowing(route.sacScaleShare) || isBreakdownWorthShowing(route.surfaceShare);
}

export default function RoutePage() {
  const { route, routesImport } = useLoaderData<typeof loader>();
  const routesOnMap = useMemo(() => [route], [route]);
  const routeLines = useRouteLines(routesOnMap);
  const routeProfile = useRouteProfile(route.slug);
  const [highlight, setHighlight] = useState<{ slug: string; distanceM: number } | null>(null);
  // A highlight belongs to one route, so it doesn't carry over when the page moves to a stage or variant.
  const highlightDistanceM = highlight?.slug === route.slug ? highlight.distanceM : null;
  const highlightAt = (distanceM: number | null) =>
    setHighlight(distanceM === null ? null : { slug: route.slug, distanceM });
  const locator = routeProfile?.locator ?? null;
  const placesStretches = useMemo(() => placesStretchesOf(route), [route]);
  const [placesStretchKey, setPlacesStretchKey] = useState(placesStretches?.[0].key ?? null);
  // Falls back to the first stretch when the key is another route's (after moving between routes on the client).
  const placesStretch =
    placesStretches?.find((stretch) => stretch.key === placesStretchKey) ?? placesStretches?.[0] ?? null;
  const placesAlongRoute = usePlacesAlongRoute(route.slug, placesStretch, route.countries);
  const [selectedPlaceId, setSelectedPlaceId] = useState<string | null>(null);
  const stagesTitle = route.kind === "stage" ? "Sections" : "Stages";

  return (
    <div className={MAP_PAGE_CLASS_NAME}>
      <AppHeader />
      <div className={MAP_PAGE_BODY_CLASS_NAME}>
        <RoutePanel initialSheetPosition="half">
          <article className="space-y-5 p-4">
            <RouteHeading route={route} />
            <RouteKeyFacts route={route} />
            <RouteActions route={route} />
            <ElevationProfileSection
              routeProfile={routeProfile}
              highlightDistanceM={highlightDistanceM}
              onHighlight={highlightAt}
            />
            <div>
              <FoldedRouteSection title="More about the route">
                <RouteMoreFacts route={route} />
              </FoldedRouteSection>
              {hasTerrainBreakdown(route) && (
                <FoldedRouteSection title="Difficulty and surface">
                  <div className="space-y-4">
                    <LengthShareBreakdown title="Difficulty" shares={route.sacScaleShare} labelFor={difficultyLabel} />
                    <LengthShareBreakdown title="Surface" shares={route.surfaceShare} labelFor={surfaceLabel} />
                  </div>
                </FoldedRouteSection>
              )}
              {route.stages.length > 0 && (
                <FoldedRouteSection title={stagesTitle} count={route.stages.length}>
                  <StageList title={stagesTitle} stages={route.stages} />
                </FoldedRouteSection>
              )}
              {route.variants.length > 0 && (
                <FoldedRouteSection title="Alternatives and links" count={route.variants.length}>
                  <ChildRoutes title="Alternatives and links" routes={route.variants} walkingEstimate="days-or-hours" />
                </FoldedRouteSection>
              )}
            </div>
            <PlacesAlongRouteSection
              state={placesAlongRoute}
              stretches={placesStretches}
              stretch={placesStretch}
              onStretchChange={setPlacesStretchKey}
              selectedPlaceId={selectedPlaceId}
              onSelectPlace={setSelectedPlaceId}
            />
            <FoldedRouteSection title="Links and data">
              <RouteLinks route={route} />
              <DataFreshness route={route} routesImport={routesImport} />
            </FoldedRouteSection>
          </article>
        </RoutePanel>
        <main className={MAP_PANE_CLASS_NAME}>
          <HikingMap
            focusBounds={route.bbox}
            routeLines={routeLines}
            highlightedPosition={locator && highlightDistanceM !== null ? locator.positionAt(highlightDistanceM) : null}
            onRoutePointed={(position) => highlightAt(locator && position ? locator.distanceNearest(position) : null)}
            places={placesAlongRoute.places}
            selectedPlaceId={selectedPlaceId}
            onPlaceSelect={setSelectedPlaceId}
          />
        </main>
      </div>
    </div>
  );
}
