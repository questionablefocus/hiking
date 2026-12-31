import { useMemo } from "react";
import { data, useLoaderData } from "react-router";

import { HikingMap } from "~/components/HikingMap";
import { PlannedDays } from "~/components/planner/PlannedDays";
import { PlanPage, usePointing } from "~/components/planner/PlanPage";
import { SavePlan } from "~/components/planner/SavePlan";
import { TripExports } from "~/components/planner/TripExports";
import { TripSettings } from "~/components/planner/TripSettings";
import { ElevationProfileChart } from "~/components/route-page/ElevationProfileChart";
import { ROUTE_DATA_CACHE_CONTROL, SAVED_PLAN_CACHE_CONTROL } from "~/lib/cache-control";
import { SHOWS_PLAN_HEADER } from "~/lib/plan-existence.server";
import type { RouteDetail } from "~/lib/route-data";
import { redirectFromOldSlug } from "~/lib/route-not-found.server";
import { findRouteBySlug } from "~/lib/routes.server";
import { findStoredPlan } from "~/lib/saved-plans.server";
import { requireSignInToPlan } from "~/lib/sign-in-to-plan.server";
import { plannedTripGpx } from "~/lib/trip-gpx";
import { tripOverlayOfDays } from "~/lib/trip-overlay";
import { profileBandsOf, tripTitle } from "~/lib/trip-summary";
import { turnstileSiteKeyFor } from "~/lib/turnstile.server";
import { useRouteLines } from "~/lib/use-route-lines";
import { type RouteProfile, useRouteProfile } from "~/lib/use-route-profile";
import { type StartingPlan, useTripPlan } from "~/lib/use-trip-plan";

import type { Route } from "./+types/plan";

interface PlanToStartFrom extends StartingPlan {
  id: string;
}

/** A saved plan to start from (`?from=<plan id>`, from "Edit a copy"), if it's a plan for this route. */
async function startingPlanFrom(request: Request, routeId: string): Promise<PlanToStartFrom | null> {
  const fromPlanId = new URL(request.url).searchParams.get("from");
  const saved = fromPlanId ? (await findStoredPlan(fromPlanId))?.plan : null;
  if (!fromPlanId || saved?.route.id !== routeId) return null;
  return { id: fromPlanId, inputs: saved.inputs, starred: saved.starred };
}

/**
 * The planner can be cached like any route page. Starting from a saved plan, it shows that plan, which its owner can
 * delete: browsers check back each time, and the page cache keeps it only while the plan exists.
 */
function plannerHeaders(startingPlan: PlanToStartFrom | null): HeadersInit {
  if (!startingPlan) return { "Cache-Control": ROUTE_DATA_CACHE_CONTROL };
  return { "Cache-Control": SAVED_PLAN_CACHE_CONTROL, [SHOWS_PLAN_HEADER]: startingPlan.id };
}

export async function loader({ params, request, context }: Route.LoaderArgs) {
  const route = await findRouteBySlug(params.slug);
  if (!route) throw (await redirectFromOldSlug(request, params.slug)) ?? data(null, { status: 404 });
  await requireSignInToPlan(request, context);
  const startingPlan = await startingPlanFrom(request, route.id);
  return data(
    {
      route,
      startingPlan: startingPlan && { inputs: startingPlan.inputs, starred: startingPlan.starred },
      turnstileSiteKey: turnstileSiteKeyFor(request),
      pageUrl: new URL(`/routes/${route.slug}/plan`, request.url).href,
    },
    { headers: plannerHeaders(startingPlan) },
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

const PLANNER_HEADING = <h2 className="text-2xl font-bold text-stone-900">Plan a trip</h2>;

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
      heading={PLANNER_HEADING}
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
              title: tripTitle(plan.days, route.name),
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
      heading={PLANNER_HEADING}
      profileChart={<div className="h-40 animate-pulse rounded-md bg-stone-100" />}
      map={<HikingMap focusBounds={route.bbox} />}
    >
      <output className="block text-sm text-stone-700">Planning your trip…</output>
    </PlanPage>
  );
}
