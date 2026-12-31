import { data, useLoaderData } from "react-router";

import { SavePlan } from "~/components/planner/SavePlan";
import { TripPlanner } from "~/components/planner/TripPlanner";
import { ROUTE_DATA_CACHE_CONTROL, SAVED_PLAN_CACHE_CONTROL } from "~/lib/cache-control";
import { showsPlan } from "~/lib/plan-existence.server";
import { redirectFromOldSlug } from "~/lib/route-not-found.server";
import { findRouteBySlug } from "~/lib/routes.server";
import { findStoredPlan } from "~/lib/saved-plans.server";
import { requireSignInToPlan } from "~/lib/sign-in-to-plan.server";
import { turnstileSiteKeyFor } from "~/lib/turnstile.server";
import type { StartingPlan } from "~/lib/use-trip-plan";

import type { Route } from "./+types/plan";

interface PlanToStartFrom extends StartingPlan {
  id: string;
  updatedAt: string;
}

/** A saved plan to start from (`?from=<plan id>`, from "Edit a copy"), if it's a plan for this route. */
async function startingPlanFrom(request: Request, routeId: string): Promise<PlanToStartFrom | null> {
  const fromPlanId = new URL(request.url).searchParams.get("from");
  const stored = fromPlanId ? await findStoredPlan(fromPlanId) : null;
  if (!fromPlanId || stored?.plan.route.id !== routeId) return null;
  return { id: fromPlanId, updatedAt: stored.updatedAt, inputs: stored.plan.inputs, starred: stored.plan.starred };
}

/**
 * The planner can be cached like any route page. Starting from a saved plan, it shows that plan, which its owner can
 * change or delete: browsers check back each time, and the page cache keeps it only while it shows the latest save.
 */
function plannerHeaders(startingPlan: PlanToStartFrom | null): HeadersInit {
  if (!startingPlan) return { "Cache-Control": ROUTE_DATA_CACHE_CONTROL };
  return { "Cache-Control": SAVED_PLAN_CACHE_CONTROL, ...showsPlan(startingPlan.id, startingPlan.updatedAt) };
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

export default function PlanTrip() {
  const { route, startingPlan, turnstileSiteKey, pageUrl } = useLoaderData<typeof loader>();
  return (
    <TripPlanner
      route={route}
      startingPlan={startingPlan}
      pageUrl={pageUrl}
      renderHeading={() => PLANNER_HEADING}
      renderFooter={(plan) => (
        <SavePlan routeId={route.id} inputs={plan.inputs} starred={plan.starred} turnstileSiteKey={turnstileSiteKey} />
      )}
    />
  );
}
