import { useMemo, useState } from "react";
import { data, Link, useLoaderData } from "react-router";

import { FOCUS_RING_CLASS_NAME } from "~/components/button-styles";
import { HikingMap } from "~/components/HikingMap";
import { MapPageShell } from "~/components/MapPageShell";
import { DataFreshness } from "~/components/route-page/DataFreshness";
import { ElevationProfileChart } from "~/components/route-page/ElevationProfileChart";
import { FoldedRouteSection } from "~/components/route-page/FoldedRouteSection";
import { LengthShareBreakdown, shownBreakdownRows } from "~/components/route-page/LengthShareBreakdown";
import { PlacesAlongRouteSection } from "~/components/route-page/PlacesAlongRoute";
import { RouteActions } from "~/components/route-page/RouteActions";
import { RouteKeyFacts, RouteMoreFacts } from "~/components/route-page/RouteFacts";
import { RouteLinks } from "~/components/route-page/RouteLinks";
import { StageList } from "~/components/route-page/StageList";
import { RouteList } from "~/components/RouteList";
import { ROUTE_DATA_CACHE_CONTROL } from "~/lib/cache-control";
import { formatDistance, formatHeight, formatMonths, formatWalkingTime } from "~/lib/format";
import { latestImportRunForRoute } from "~/lib/import-runs.server";
import { difficultyLabel, surfaceLabel } from "~/lib/osm-tag-labels";
import { placesStretchesOf } from "~/lib/places-stretches";
import type { ParentLink, RouteDetail } from "~/lib/route-data";
import { redirectFromOldSlug } from "~/lib/route-not-found.server";
import { routeSectionAttribute } from "~/lib/route-sections";
import { findRouteBySlug } from "~/lib/routes.server";
import { usePlacesAlongRoute } from "~/lib/use-places-along-route";
import { usePointing } from "~/lib/use-pointing";
import { useRouteLines } from "~/lib/use-route-lines";
import { type RouteProfileState, useRouteProfile } from "~/lib/use-route-profile";
import { walkingEffortOf } from "~/lib/walking-time";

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
  const effort = walkingEffortOf(walkingSeconds, thruHikeTimeFactor);
  if (effort.kind === "thru-hike") return `${formatMonths(effort.thruHike.months)} as a thru-hike (${hours})`;
  return effort.kind === "multi-day" ? `${effort.days} days (${hours})` : hours;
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

function ElevationProfileSection({
  routeProfileState,
  highlightDistanceM,
  onHighlight,
}: {
  routeProfileState: RouteProfileState;
  highlightDistanceM: number | null;
  onHighlight: (distanceM: number | null) => void;
}) {
  const { profile: routeProfile, status, retry } = routeProfileState;
  return (
    <section aria-label="Elevation profile" {...routeSectionAttribute("elevationProfile")} className="space-y-2">
      <h3 className="font-semibold text-stone-900">Elevation profile</h3>
      {routeProfile ? (
        <ElevationProfileChart
          profile={routeProfile.profile}
          highlightDistanceM={highlightDistanceM}
          onHighlight={onHighlight}
        />
      ) : status === "failed" ? (
        <div role="alert" className="space-y-2 rounded-md bg-red-50 p-3 text-sm text-red-900">
          <p>Couldn&apos;t load the elevation profile.</p>
          <button
            type="button"
            onClick={retry}
            className={`min-h-11 rounded-lg border border-stone-300 bg-white px-3 font-semibold text-stone-800 hover:bg-stone-100 ${FOCUS_RING_CLASS_NAME}`}
          >
            Try again
          </button>
        </div>
      ) : (
        <div className="h-40 animate-pulse rounded-md bg-stone-100" aria-label="Loading the elevation profile" />
      )}
    </section>
  );
}

/** Whether the route has a difficulty or surface breakdown worth showing. */
function hasTerrainBreakdown(route: RouteDetail): boolean {
  return shownBreakdownRows(route.sacScaleShare).length > 0 || shownBreakdownRows(route.surfaceShare).length > 0;
}

export default function RoutePage() {
  const { route, routesImport } = useLoaderData<typeof loader>();
  const routesOnMap = useMemo(() => [route], [route]);
  const routeLines = useRouteLines(routesOnMap);
  const routeProfileState = useRouteProfile(route.slug);
  const { pointedDistanceM: highlightDistanceM, pointAt: highlightAt } = usePointing(route.slug);
  const locator = routeProfileState.profile?.locator ?? null;
  const placesStretches = useMemo(() => placesStretchesOf(route), [route]);
  const [placesStretchKey, setPlacesStretchKey] = useState(placesStretches?.[0].key ?? null);
  // Falls back to the first stretch when the key is another route's (after moving between routes on the client).
  const placesStretch =
    placesStretches?.find((stretch) => stretch.key === placesStretchKey) ?? placesStretches?.[0] ?? null;
  const placesAlongRoute = usePlacesAlongRoute(route.slug, placesStretch, route.countries);
  const [selectedPlace, setSelectedPlace] = useState<{ slug: string; placeId: string } | null>(null);
  const selectedPlaceId = selectedPlace?.slug === route.slug ? selectedPlace.placeId : null;
  const selectPlace = (placeId: string) => setSelectedPlace({ slug: route.slug, placeId });
  const stagesTitle = route.kind === "stage" ? "Sections" : "Stages";

  return (
    <MapPageShell
      initialSheetPosition="half"
      panel={
        /* Keyed by route, so moving to another route (a stage, say) starts with its folds closed. */
        <article key={route.slug} className="space-y-5 p-4">
          <RouteHeading route={route} />
          <RouteKeyFacts route={route} />
          <RouteActions route={route} />
          <ElevationProfileSection
            routeProfileState={routeProfileState}
            highlightDistanceM={highlightDistanceM}
            onHighlight={highlightAt}
          />
          <div>
            <FoldedRouteSection title="More about the route">
              <RouteMoreFacts route={route} />
            </FoldedRouteSection>
            {hasTerrainBreakdown(route) && (
              <FoldedRouteSection title="Difficulty and surface" section="terrain">
                <div className="space-y-4">
                  <LengthShareBreakdown title="Difficulty" shares={route.sacScaleShare} labelFor={difficultyLabel} />
                  <LengthShareBreakdown title="Surface" shares={route.surfaceShare} labelFor={surfaceLabel} />
                </div>
              </FoldedRouteSection>
            )}
            {route.stages.length > 0 && (
              <FoldedRouteSection title={stagesTitle} count={route.stages.length} section="stages">
                <StageList title={stagesTitle} stages={route.stages} />
              </FoldedRouteSection>
            )}
            {route.variants.length > 0 && (
              <FoldedRouteSection title="Alternatives and links" count={route.variants.length} section="alternatives">
                <div className="-mx-4">
                  <RouteList routes={route.variants} label="Alternatives and links" walkingEstimate="days-or-hours" />
                </div>
              </FoldedRouteSection>
            )}
          </div>
          <PlacesAlongRouteSection
            state={placesAlongRoute}
            stretches={placesStretches}
            stretch={placesStretch}
            onStretchChange={setPlacesStretchKey}
            selectedPlaceId={selectedPlaceId}
            onSelectPlace={selectPlace}
          />
          <FoldedRouteSection title="Links and data" section="linksAndData">
            <RouteLinks route={route} />
            <DataFreshness route={route} routesImport={routesImport} />
          </FoldedRouteSection>
        </article>
      }
      map={
        <HikingMap
          focusBounds={route.bbox}
          routeLines={routeLines}
          highlightedPosition={locator && highlightDistanceM !== null ? locator.positionAt(highlightDistanceM) : null}
          onRoutePointed={(position) => highlightAt(locator && position ? locator.distanceNearest(position) : null)}
          places={placesAlongRoute.places}
          selectedPlaceId={selectedPlaceId}
          onPlaceSelect={selectPlace}
        />
      }
    />
  );
}
