import { useMemo, useState } from "react";
import { data, Link, useLoaderData } from "react-router";

import { AppHeader } from "~/components/AppHeader";
import { DataSourcesFooter } from "~/components/DataSourcesFooter";
import { ElevationCredit } from "~/components/ElevationCredit";
import { HikingMap } from "~/components/HikingMap";
import { PlanControls } from "~/components/planner/PlanControls";
import { SavePlan } from "~/components/planner/SavePlan";
import { TripExports } from "~/components/planner/TripExports";
import { TripItinerary } from "~/components/planner/TripItinerary";
import { ElevationProfileChart } from "~/components/route-page/ElevationProfileChart";
import { RoutePanel } from "~/components/RoutePanel";
import { ROUTE_DATA_CACHE_CONTROL } from "~/lib/cache-control";
import { redirectFromOldSlug } from "~/lib/route-not-found.server";
import { findRouteBySlug } from "~/lib/routes.server";
import { findSavedPlan } from "~/lib/saved-plans.server";
import { tripOverlayOf } from "~/lib/trip-overlay";
import { turnstileSiteKeyFor } from "~/lib/turnstile.server";
import { useRouteLines } from "~/lib/use-route-lines";
import { useTripPlanner } from "~/lib/use-trip-planner";

import type { Route } from "./+types/plan";

/** A saved plan's inputs to start from (`?from=<plan id>`, from "Edit a copy"), if it's a plan for this route. */
async function savedInputsFrom(request: Request, routeId: string) {
  const fromPlanId = new URL(request.url).searchParams.get("from");
  const saved = fromPlanId ? await findSavedPlan(fromPlanId) : null;
  return saved?.route.id === routeId ? saved.inputs : null;
}

export async function loader({ params, request }: Route.LoaderArgs) {
  const route = await findRouteBySlug(params.slug);
  if (!route) throw (await redirectFromOldSlug(request, params.slug)) ?? data(null, { status: 404 });
  const savedInputs = await savedInputsFrom(request, route.id);
  return data(
    {
      route,
      savedInputs,
      turnstileSiteKey: turnstileSiteKeyFor(request),
      pageUrl: new URL(`/routes/${route.slug}/plan`, request.url).href,
    },
    { headers: savedInputs ? {} : { "Cache-Control": ROUTE_DATA_CACHE_CONTROL } },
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
      content: `Split the ${route.name} into days, with somewhere to stay each night, water and resupply on the way.`,
    },
  ];
}

export default function PlanTrip() {
  const { route, savedInputs, turnstileSiteKey, pageUrl } = useLoaderData<typeof loader>();
  const planner = useTripPlanner(route, savedInputs);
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
  const locator = planner.routeProfile?.locator ?? null;
  const tripOverlay = useMemo(
    () => (planner.plan && locator ? tripOverlayOf(planner.plan, locator) : null),
    [planner.plan, locator],
  );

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
              {planner.routeProfile ? (
                <ElevationProfileChart
                  profile={planner.routeProfile.profile}
                  highlightDistanceM={pointedDistanceM}
                  onHighlight={pointAt}
                />
              ) : (
                <div className="h-40 animate-pulse rounded-md bg-stone-100" />
              )}
              <ElevationCredit />
            </section>
            <PlanControls
              route={route}
              planner={planner}
              pointedKm={lastPointedDistanceM === null ? null : lastPointedDistanceM / 1000}
            />
            {planner.plan ? (
              <TripItinerary
                plan={planner.plan}
                profile={planner.routeProfile?.profile ?? null}
                actions={{
                  stayAt: (day, placeId) => planner.setDayEnd(day, { kind: "place", placeId }),
                  endDayNear: (day, km) => planner.setDayEnd(day, { kind: "km", km }),
                  toggleRestAfterNight: planner.toggleRestAfterNight,
                  restAfterNights: planner.inputs?.restAfterNights ?? [],
                }}
              />
            ) : (
              <output className="block text-sm text-stone-700">Planning your trip…</output>
            )}
            {planner.plan && planner.routeProfile?.locator && (
              <TripExports
                title={`${planner.plan.days.length}-day trip on the ${route.name}`}
                slug={route.slug}
                pageUrl={pageUrl}
                plan={planner.plan}
                profile={planner.routeProfile.profile}
                locator={planner.routeProfile.locator}
              />
            )}
            {planner.plan && planner.inputs && (
              <SavePlan
                routeId={route.id}
                inputs={planner.inputs}
                plan={planner.plan}
                turnstileSiteKey={turnstileSiteKey}
              />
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
            tripOverlay={tripOverlay}
          />
        </main>
      </div>
    </div>
  );
}
