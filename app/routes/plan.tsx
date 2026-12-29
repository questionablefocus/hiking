import { useMemo, useState } from "react";
import { data, Link, useLoaderData } from "react-router";

import { AppHeader } from "~/components/AppHeader";
import { DataSourcesFooter } from "~/components/DataSourcesFooter";
import { ElevationCredit } from "~/components/ElevationCredit";
import { HikingMap } from "~/components/HikingMap";
import { PlannedDays } from "~/components/planner/PlannedDays";
import { TripExports } from "~/components/planner/TripExports";
import { TripSettings } from "~/components/planner/TripSettings";
import { ElevationProfileChart } from "~/components/route-page/ElevationProfileChart";
import { RoutePanel } from "~/components/RoutePanel";
import { ROUTE_DATA_CACHE_CONTROL } from "~/lib/cache-control";
import type { PlaceAlongRoute } from "~/lib/place-data";
import type { RouteLocator } from "~/lib/route-measure";
import { redirectFromOldSlug } from "~/lib/route-not-found.server";
import { findRouteBySlug } from "~/lib/routes.server";
import { plannedTripGpx, type TripGpxForm } from "~/lib/trip-gpx";
import { tripOverlayOfDays } from "~/lib/trip-overlay";
import type { DayStats, StarredByNight } from "~/lib/trip-plan";
import { useRouteLines } from "~/lib/use-route-lines";
import { useTripPlan } from "~/lib/use-trip-plan";
import type { ElevationProfile } from "~/lib/walking-time";

import type { Route } from "./+types/plan";

export async function loader({ params, request }: Route.LoaderArgs) {
  const route = await findRouteBySlug(params.slug);
  if (!route) throw (await redirectFromOldSlug(request, params.slug)) ?? data(null, { status: 404 });
  return data(
    { route, pageUrl: new URL(`/routes/${route.slug}/plan`, request.url).href },
    { headers: { "Cache-Control": ROUTE_DATA_CACHE_CONTROL } },
  );
}

export function headers({ loaderHeaders }: Route.HeadersArgs): Headers {
  return loaderHeaders;
}

export function meta({ loaderData }: Route.MetaArgs): Route.MetaDescriptors {
  if (!loaderData) return [{ title: "Route not found · Hiking" }];
  const { route } = loaderData;
  return [
    { title: `Plan a trip on the ${route.name} · Hiking` },
    {
      name: "description",
      content: `Split the ${route.name} into days, and find places to stay, water and food near each night's stop.`,
    },
  ];
}

/** Each walking day as distances along the route, for the profile's day bands. */
function profileBandsOf(days: DayStats[]): { fromM: number; toM: number }[] {
  return days.flatMap((day) => (day.kind === "walk" ? [{ fromM: day.fromKm * 1000, toM: day.toKm * 1000 }] : []));
}

/** The places looked up near each night, each once, for the map. */
function placesOnMapOf(placesNearNight: Map<number, PlaceAlongRoute[]>): PlaceAlongRoute[] {
  const byId = new Map([...placesNearNight.values()].flat().map((place) => [place.id, place]));
  return [...byId.values()];
}

function gpxMakerFor(
  { days, starredGroups }: { days: DayStats[]; starredGroups: StarredByNight },
  { profile, locator }: { profile: ElevationProfile; locator: RouteLocator },
  routeName: string,
  pageUrl: string,
) {
  return (form: TripGpxForm) =>
    plannedTripGpx({
      title: `${days.length}-day trip on the ${routeName}`,
      pageUrl,
      days,
      starred: starredGroups,
      profile,
      locator,
      form,
      generatedAt: new Date(),
    });
}

export default function PlanTrip() {
  const { route, pageUrl } = useLoaderData<typeof loader>();
  const plan = useTripPlan(route);
  const routesOnMap = useMemo(() => [route], [route]);
  const routeLines = useRouteLines(routesOnMap);
  const [pointed, setPointed] = useState<{ slug: string; distanceM: number } | null>(null);
  // The last point pointed at stays available for "Start at" and "Finish at" after the pointer moves away.
  const [lastPointed, setLastPointed] = useState<{ slug: string; distanceM: number } | null>(null);
  const pointedDistanceM = pointed?.slug === route.slug ? pointed.distanceM : null;
  const lastPointedDistanceM = lastPointed?.slug === route.slug ? lastPointed.distanceM : null;
  const pointAt = (distanceM: number | null) => {
    setPointed(distanceM === null ? null : { slug: route.slug, distanceM });
    if (distanceM !== null) setLastPointed({ slug: route.slug, distanceM });
  };
  const locator = plan.routeProfile?.locator ?? null;
  const tripOverlay = useMemo(
    () => (plan.days && locator ? tripOverlayOfDays(plan.days, locator) : null),
    [plan.days, locator],
  );
  const profileBands = useMemo(() => (plan.days ? profileBandsOf(plan.days) : undefined), [plan.days]);
  const { placesNearNight } = plan;
  const placesOnMap = useMemo(() => placesOnMapOf(placesNearNight), [placesNearNight]);

  return (
    <div className="flex h-dvh flex-col print:h-auto">
      <AppHeader />
      <div className="relative flex min-h-0 flex-1 print:block">
        <RoutePanel initialSheetPosition="half">
          <article className="space-y-5 p-4">
            <header className="space-y-1">
              <p className="text-sm">
                <Link
                  to={`/routes/${route.slug}`}
                  className="font-medium text-accent-700 underline underline-offset-2 hover:text-accent-800"
                >
                  {`← ${route.name}`}
                </Link>
              </p>
              <h2 className="text-2xl font-bold text-stone-900">Plan a trip</h2>
            </header>
            <section aria-label="Elevation profile" className="space-y-2 print:hidden">
              {plan.routeProfile ? (
                <ElevationProfileChart
                  profile={plan.routeProfile.profile}
                  highlightDistanceM={pointedDistanceM}
                  onHighlight={pointAt}
                  days={profileBands}
                />
              ) : (
                <div className="h-40 animate-pulse rounded-md bg-stone-100" />
              )}
              <ElevationCredit />
            </section>
            <TripSettings
              route={route}
              plan={plan}
              pointedKm={lastPointedDistanceM === null ? null : lastPointedDistanceM / 1000}
            />
            {plan.days && plan.routeProfile ? (
              <>
                <PlannedDays plan={plan} profile={plan.routeProfile.profile} />
                {locator && (
                  <TripExports
                    slug={route.slug}
                    gpxFor={gpxMakerFor(
                      { days: plan.days, starredGroups: plan.starredGroups },
                      { profile: plan.routeProfile.profile, locator },
                      route.name,
                      pageUrl,
                    )}
                  />
                )}
              </>
            ) : (
              <output className="block text-sm text-stone-700">Planning your trip…</output>
            )}
          </article>
          <DataSourcesFooter />
        </RoutePanel>
        <main className="relative min-w-0 flex-1 print:hidden">
          <HikingMap
            focusBounds={route.bbox}
            routeLines={routeLines}
            highlightedPosition={locator && pointedDistanceM !== null ? locator.positionAt(pointedDistanceM) : null}
            onRoutePointed={(position) => pointAt(locator && position ? locator.distanceNearest(position) : null)}
            places={placesOnMap}
            tripOverlay={tripOverlay}
          />
        </main>
      </div>
    </div>
  );
}
