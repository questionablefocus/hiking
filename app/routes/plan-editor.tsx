import { useMemo } from "react";
import { data, redirect, useLoaderData, useNavigate } from "react-router";

import { TripPlanner } from "~/components/planner/TripPlanner";
import { PlanLabel } from "~/components/plans/PlanLabel";
import { signInPath } from "~/lib/account";
import { useDistanceUnits } from "~/lib/distance-units";
import { type PlanPeople, type Viewer, viewerOf } from "~/lib/plan-viewer";
import { findRouteById } from "~/lib/routes.server";
import { findStoredPlan } from "~/lib/saved-plans.server";
import { requireSignInToPlan } from "~/lib/sign-in-to-plan.server";
import { formatTripSummary, tripTitle } from "~/lib/trip-summary";
import { type AutosaveStatus, usePlanAutosave } from "~/lib/use-plan-autosave";
import type { TripPlanState } from "~/lib/use-trip-plan";

import type { Route } from "./+types/plan-editor";

/**
 * Editing a saved plan at its own link (PLAN A10b): its owner and the people they invited (A10c), signed in. Anyone
 * else is shown the plan's page, where they can save a copy. Where signing in is off, no plan has anyone who can edit
 * it.
 */
export async function loader({ params, request, context }: Route.LoaderArgs) {
  const session = await requireSignInToPlan(request, context);
  const stored = session ? await findStoredPlan(params.id, session.accountId) : null;
  if (!session || !stored) throw data(null, { status: 404 });
  const viewer = viewerOf(stored, session.accountId);
  if (viewer !== "owner" && viewer !== "collaborator") throw redirect(`/plans/${params.id}`);
  const route = await findRouteById(stored.plan.route.id);
  if (!route) throw data(null, { status: 404 });
  return data(
    {
      id: params.id,
      route,
      startingPlan: { inputs: stored.plan.inputs, starred: stored.plan.starred },
      savedAt: stored.updatedAt,
      viewer,
      people: { ownerName: stored.ownerName, copiedFrom: stored.copiedFrom },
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

/** Whether the plan's changes are saved, or why not, and what to do about it. */
function SaveStatus({ status, planId }: { status: AutosaveStatus; planId: string }) {
  if (status.state !== "failed") return STATUS_TEXT[status.state];
  if (status.isSignedOut) {
    return (
      <>
        {`${status.message} `}
        <a
          href={signInPath(`/plans/${planId}/edit`)}
          target="_blank"
          rel="noopener"
          className="font-semibold underline"
        >
          Sign in again in a new tab
        </a>
        , and they&apos;ll be saved here.
      </>
    );
  }
  return status.isRetrying ? `${status.message} Trying again soon.` : status.message;
}

/** The plan's title and facts, whether its changes are saved, and the way back to its page once done. */
function EditorHeading({
  planId,
  savedAt,
  routeName,
  plan,
  viewer,
  people,
}: {
  planId: string;
  savedAt: string;
  routeName: string;
  plan: TripPlanState;
  viewer: Viewer;
  people: PlanPeople;
}) {
  const [units] = useDistanceUnits();
  const navigate = useNavigate();
  const content = useMemo(() => ({ inputs: plan.inputs, starred: plan.starred }), [plan.inputs, plan.starred]);
  const { status, saveNow } = usePlanAutosave(planId, savedAt, content);

  return (
    <>
      <PlanLabel viewer={viewer} people={people} />
      <h2 className="text-2xl font-bold text-stone-900">{tripTitle(plan.days, routeName)}</h2>
      <p className="text-sm text-stone-700">{formatTripSummary(plan.days, units)}</p>
      <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
        <output aria-live="polite" className="text-sm text-stone-700">
          <SaveStatus status={status} planId={planId} />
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
  const { id, route, startingPlan, savedAt, viewer, people, pageUrl } = useLoaderData<typeof loader>();
  return (
    <TripPlanner
      key={id}
      route={route}
      startingPlan={startingPlan}
      pageUrl={pageUrl}
      renderHeading={(plan) =>
        plan ? (
          <EditorHeading
            planId={id}
            savedAt={savedAt}
            routeName={route.name}
            plan={plan}
            viewer={viewer}
            people={people}
          />
        ) : (
          <>
            <PlanLabel viewer={viewer} people={people} />
            <h2 className="text-2xl font-bold text-stone-900">Opening the plan…</h2>
          </>
        )
      }
    />
  );
}
