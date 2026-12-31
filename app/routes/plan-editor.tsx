import { type ReactNode, useMemo } from "react";
import { data, redirect, useLoaderData, useNavigate } from "react-router";

import { TripPlanner } from "~/components/planner/TripPlanner";
import { PlanLabel } from "~/components/plans/PlanLabel";
import { signInPath } from "~/lib/account";
import { useDistanceUnits } from "~/lib/distance-units";
import { planLabel, type Viewer, viewerOf } from "~/lib/plan-viewer";
import { findRouteById } from "~/lib/routes.server";
import { findStoredPlan } from "~/lib/saved-plans.server";
import { requireSignInToPlan } from "~/lib/sign-in-to-plan.server";
import { formatTripSummary, tripTitle } from "~/lib/trip-summary";
import { type LiveStatus, useLivePlan } from "~/lib/use-live-plan";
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
      // A plan with others on it is edited live, together (A10d); one of the owner's alone saves as they go (A10b).
      isLive: viewer === "collaborator" || stored.collaboratorCount > 0,
      viewer,
      label: planLabel(viewer, stored, true),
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
    { title: `Editing the trip on the ${loaderData.route.name} · Hiking` },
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

interface EditorHeadingProps {
  planId: string;
  savedAt: string;
  routeName: string;
  plan: TripPlanState;
  viewer: Viewer;
  label: string | null;
}

/** The plan's title and facts, whether its changes are saved (`status`), and the way back to its page once done. */
function EditorHeadingFrame({
  planId,
  routeName,
  plan,
  viewer,
  label,
  status,
  saveNow,
}: EditorHeadingProps & { status: ReactNode; saveNow: () => Promise<boolean> }) {
  const [units] = useDistanceUnits();
  const navigate = useNavigate();
  return (
    <>
      <PlanLabel label={label} viewer={viewer} />
      <h2 className="text-2xl font-bold text-stone-900">{tripTitle(plan.days, routeName)}</h2>
      <p className="text-sm text-stone-700">{formatTripSummary(plan.days, units)}</p>
      <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
        <output aria-live="polite" className="text-sm text-stone-700">
          {status}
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

/** A plan of the owner's alone: each change saved to its link a moment after it's made. */
function SavingEditorHeading(props: EditorHeadingProps) {
  const { plan, planId, savedAt } = props;
  const content = useMemo(() => ({ inputs: plan.inputs, starred: plan.starred }), [plan.inputs, plan.starred]);
  const { status, saveNow } = usePlanAutosave(planId, savedAt, content);
  return <EditorHeadingFrame {...props} status={<SaveStatus status={status} planId={planId} />} saveNow={saveNow} />;
}

/** "Alex", "Alex and Sam", "Alex, Sam and Kim". */
function namesOf(people: string[]): string {
  return people.length <= 1 ? people.join("") : `${people.slice(0, -1).join(", ")} and ${people.at(-1)}`;
}

function liveStatusText(status: LiveStatus): string {
  switch (status.state) {
    case "connecting":
      return "Connecting…";
    case "reconnecting":
      return "Reconnecting… your changes will be shared once it's back.";
    case "ended":
      return status.message;
    case "live":
      return status.people.length === 0
        ? "Live: your changes are shared and saved as you make them. No one else is here just now."
        : `${namesOf(status.people)} ${status.people.length === 1 ? "is" : "are"} here too: you see each other's changes as you make them.`;
  }
}

/** A plan with others on it: edited live, together, and saved by its room (A10d). */
function LiveEditorHeading(props: EditorHeadingProps) {
  const { status, saveNow } = useLivePlan(props.planId, props.plan);
  return <EditorHeadingFrame {...props} status={liveStatusText(status)} saveNow={saveNow} />;
}

export default function PlanEditor() {
  const { id, route, startingPlan, savedAt, isLive, viewer, label, pageUrl } = useLoaderData<typeof loader>();
  const EditorHeading = isLive ? LiveEditorHeading : SavingEditorHeading;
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
            label={label}
          />
        ) : (
          <>
            <PlanLabel label={label} viewer={viewer} />
            <h2 className="text-2xl font-bold text-stone-900">Opening the plan…</h2>
          </>
        )
      }
    />
  );
}
