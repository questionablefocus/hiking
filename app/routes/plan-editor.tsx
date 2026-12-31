import { useMemo } from "react";
import { data, redirect, useLoaderData, useNavigate } from "react-router";

import { TripPlanner } from "~/components/planner/TripPlanner";
import { useDistanceUnits } from "~/lib/distance-units";
import { findRouteById } from "~/lib/routes.server";
import { findStoredPlan } from "~/lib/saved-plans.server";
import { requireSignInToPlan } from "~/lib/sign-in-to-plan.server";
import { formatTripSummary, tripTitle } from "~/lib/trip-summary";
import { type AutosaveStatus, usePlanAutosave } from "~/lib/use-plan-autosave";
import type { TripPlanState } from "~/lib/use-trip-plan";

import type { Route } from "./+types/plan-editor";

/**
 * Editing a saved plan at its own link (PLAN A10b): only its owner, signed in. Anyone else is shown the plan's page,
 * where they can save a copy. Where signing in is off, no plan has anyone who can edit it.
 */
export async function loader({ params, request, context }: Route.LoaderArgs) {
  const session = await requireSignInToPlan(request, context);
  const stored = session ? await findStoredPlan(params.id) : null;
  if (!session || !stored) throw data(null, { status: 404 });
  if (stored.ownerAccountId !== session.accountId) throw redirect(`/plans/${params.id}`);
  const route = await findRouteById(stored.plan.route.id);
  if (!route) throw data(null, { status: 404 });
  return data(
    {
      id: params.id,
      route,
      startingPlan: { inputs: stored.plan.inputs, starred: stored.plan.starred },
      pageUrl: new URL(`/plans/${params.id}`, request.url).href,
    },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}

export function headers({ loaderHeaders }: Route.HeadersArgs): Headers {
  return loaderHeaders;
}

export function meta({ loaderData }: Route.MetaArgs): Route.MetaDescriptors {
  if (!loaderData) return [{ title: "Plan not found · Hiking" }];
  return [
    { title: `Editing your trip on the ${loaderData.route.name} · Hiking` },
    { name: "robots", content: "noindex, nofollow" },
  ];
}

const STATUS_TEXT: Record<Exclude<AutosaveStatus["state"], "failed">, string> = {
  saved: "All changes saved",
  unsaved: "Saving soon…",
  saving: "Saving…",
};

function statusText(status: AutosaveStatus): string {
  if (status.state !== "failed") return STATUS_TEXT[status.state];
  return status.willRetry ? `${status.message} Trying again soon.` : status.message;
}

/** The plan's title and facts, whether its changes are saved, and the way back to its page once done. */
function EditorHeading({ planId, routeName, plan }: { planId: string; routeName: string; plan: TripPlanState }) {
  const [units] = useDistanceUnits();
  const navigate = useNavigate();
  const content = useMemo(() => ({ inputs: plan.inputs, starred: plan.starred }), [plan.inputs, plan.starred]);
  const { status, saveNow } = usePlanAutosave(planId, content);

  return (
    <>
      <h2 className="text-2xl font-bold text-stone-900">{tripTitle(plan.days, routeName)}</h2>
      <p className="text-sm text-stone-700">{formatTripSummary(plan.days, units)}</p>
      <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
        <output aria-live="polite" className="text-sm text-stone-700">
          {statusText(status)}
        </output>
        <button
          type="button"
          onClick={async () => {
            if (await saveNow()) navigate(`/plans/${planId}`);
          }}
          className="flex min-h-11 items-center justify-center rounded-lg bg-accent-700 px-4 font-semibold text-white hover:bg-accent-800"
        >
          Done
        </button>
      </div>
    </>
  );
}

export default function PlanEditor() {
  const { id, route, startingPlan, pageUrl } = useLoaderData<typeof loader>();
  return (
    <TripPlanner
      key={id}
      route={route}
      startingPlan={startingPlan}
      pageUrl={pageUrl}
      renderHeading={(plan) =>
        plan ? (
          <EditorHeading planId={id} routeName={route.name} plan={plan} />
        ) : (
          <h2 className="text-2xl font-bold text-stone-900">Your plan</h2>
        )
      }
    />
  );
}
