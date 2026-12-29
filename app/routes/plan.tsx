import { type ReactNode, useMemo, useState } from "react";
import { data, Link, useLoaderData } from "react-router";

import { AppHeader } from "~/components/AppHeader";
import { DataSourcesFooter } from "~/components/DataSourcesFooter";
import { ElevationCredit } from "~/components/ElevationCredit";
import { HikingMap } from "~/components/HikingMap";
import { PlannedDays } from "~/components/planner/PlannedDays";
import { SavePlan } from "~/components/planner/SavePlan";
import { TripExports } from "~/components/planner/TripExports";
import { TripSettings } from "~/components/planner/TripSettings";
import { ElevationProfileChart } from "~/components/route-page/ElevationProfileChart";
import { RoutePanel } from "~/components/RoutePanel";
import { ROUTE_DATA_CACHE_CONTROL } from "~/lib/cache-control";
import type { RouteDetail } from "~/lib/route-data";
import { redirectFromOldSlug } from "~/lib/route-not-found.server";
import { findRouteBySlug } from "~/lib/routes.server";
import { findSavedPlan } from "~/lib/saved-plans.server";
import { plannedTripGpx } from "~/lib/trip-gpx";
import { tripOverlayOfDays } from "~/lib/trip-overlay";
import type { DayStats } from "~/lib/trip-plan";
import { turnstileSiteKeyFor } from "~/lib/turnstile.server";
import { useRouteLines } from "~/lib/use-route-lines";
import { type RouteProfile, useRouteProfile } from "~/lib/use-route-profile";
import { type StartingPlan, useTripPlan } from "~/lib/use-trip-plan";

import type { Route } from "./+types/plan";

/** A saved plan to start from (`?from=<plan id>`, from "Edit a copy"), if it's a plan for this route. */
async function startingPlanFrom(request: Request, routeId: string): Promise<StartingPlan | null> {
  const fromPlanId = new URL(request.url).searchParams.get("from");
  const saved = fromPlanId ? await findSavedPlan(fromPlanId) : null;
  if (saved?.route.id !== routeId) return null;
  const { direction, fromKm, toKm, days, starred } = saved;
  return { inputs: { direction, fromKm, toKm, days }, starred };
}

export async function loader({ params, request }: Route.LoaderArgs) {
  const route = await findRouteBySlug(params.slug);
  if (!route) throw (await redirectFromOldSlug(request, params.slug)) ?? data(null, { status: 404 });
  const startingPlan = await startingPlanFrom(request, route.id);
  return data(
    {
      route,
      startingPlan,
      turnstileSiteKey: turnstileSiteKeyFor(request),
      pageUrl: new URL(`/routes/${route.slug}/plan`, request.url).href,
    },
    { headers: startingPlan ? {} : { "Cache-Control": ROUTE_DATA_CACHE_CONTROL } },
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

/** Where someone is pointing on the profile or map, and the last point they pointed at (to start or finish there). */
function usePointing(slug: string) {
  const [pointed, setPointed] = useState<{ slug: string; distanceM: number } | null>(null);
  const [lastPointed, setLastPointed] = useState<{ slug: string; distanceM: number } | null>(null);
  const pointAt = (distanceM: number | null) => {
    setPointed(distanceM === null ? null : { slug, distanceM });
    if (distanceM !== null) setLastPointed({ slug, distanceM });
  };
  return {
    pointedDistanceM: pointed?.slug === slug ? pointed.distanceM : null,
    lastPointedKm: lastPointed?.slug === slug ? lastPointed.distanceM / 1000 : null,
    pointAt,
  };
}

function PlanPage({
  route,
  profileChart,
  children,
  map,
}: {
  route: RouteDetail;
  profileChart: ReactNode;
  children: ReactNode;
  map: ReactNode;
}) {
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
              {profileChart}
              <ElevationCredit />
            </section>
            {children}
          </article>
          <DataSourcesFooter />
        </RoutePanel>
        <main className="relative min-w-0 flex-1 print:hidden">{map}</main>
      </div>
    </div>
  );
}

function Planner({
  route,
  routeProfile,
  startingPlan,
  turnstileSiteKey,
  pageUrl,
}: {
  route: RouteDetail;
  routeProfile: RouteProfile;
  startingPlan: StartingPlan | null;
  turnstileSiteKey: string;
  pageUrl: string;
}) {
  const plan = useTripPlan(route, routeProfile, startingPlan);
  const routesOnMap = useMemo(() => [route], [route]);
  const routeLines = useRouteLines(routesOnMap);
  const { pointedDistanceM, lastPointedKm, pointAt } = usePointing(route.slug);
  const { profile, locator } = routeProfile;
  const tripOverlay = useMemo(() => (locator ? tripOverlayOfDays(plan.days, locator) : null), [plan.days, locator]);
  const profileBands = useMemo(() => profileBandsOf(plan.days), [plan.days]);

  return (
    <PlanPage
      route={route}
      profileChart={
        <ElevationProfileChart
          profile={profile}
          highlightDistanceM={pointedDistanceM}
          onHighlight={pointAt}
          days={profileBands}
        />
      }
      map={
        <HikingMap
          focusBounds={route.bbox}
          routeLines={routeLines}
          highlightedPosition={locator && pointedDistanceM !== null ? locator.positionAt(pointedDistanceM) : null}
          onRoutePointed={(position) => pointAt(locator && position ? locator.distanceNearest(position) : null)}
          places={plan.placesOnMap}
          tripOverlay={tripOverlay}
        />
      }
    >
      <TripSettings route={route} plan={plan} pointedKm={lastPointedKm} />
      <PlannedDays plan={plan} profile={profile} />
      {locator && (
        <TripExports
          slug={route.slug}
          gpxFor={(form) =>
            plannedTripGpx({
              title: `${plan.days.length}-day trip on the ${route.name}`,
              pageUrl,
              days: plan.days,
              starred: plan.starredGroups,
              profile,
              locator,
              form,
              generatedAt: new Date(),
            })
          }
        />
      )}
      <SavePlan routeId={route.id} inputs={plan.inputs} starred={plan.starred} turnstileSiteKey={turnstileSiteKey} />
    </PlanPage>
  );
}

export default function PlanTrip() {
  const { route, startingPlan, turnstileSiteKey, pageUrl } = useLoaderData<typeof loader>();
  const routeProfile = useRouteProfile(route.slug);
  if (routeProfile) {
    return (
      <Planner
        route={route}
        routeProfile={routeProfile}
        startingPlan={startingPlan}
        turnstileSiteKey={turnstileSiteKey}
        pageUrl={pageUrl}
      />
    );
  }
  return (
    <PlanPage
      route={route}
      profileChart={<div className="h-40 animate-pulse rounded-md bg-stone-100" />}
      map={<HikingMap focusBounds={route.bbox} />}
    >
      <output className="block text-sm text-stone-700">Planning your trip…</output>
    </PlanPage>
  );
}
