import { useMemo, useState } from "react";
import { data, useLoaderData, useSearchParams } from "react-router";

import { LINK_BUTTON_CLASS_NAME } from "~/components/button-styles";
import { SavePlan } from "~/components/planner/SavePlan";
import { TripPlanner } from "~/components/planner/TripPlanner";
import { useAccount } from "~/lib/account";
import { ROUTE_DATA_CACHE_CONTROL, SAVED_PLAN_CACHE_CONTROL } from "~/lib/cache-control";
import { formatLocalDate } from "~/lib/format";
import { showsPlan } from "~/lib/plan-pages.server";
import {
  forgetPlannerDraft,
  type PlannerDraft,
  plannerDraftKey,
  readPlannerDraft,
  useKeptAsDraft,
} from "~/lib/planner-draft";
import { redirectFromOldSlug } from "~/lib/route-not-found.server";
import { findRouteById, findRouteBySlug } from "~/lib/routes.server";
import type { PlanContent } from "~/lib/saved-plan";
import { findStoredPlan } from "~/lib/saved-plans.server";
import { requireSignInToPlan } from "~/lib/sign-in-to-plan.server";
import { turnstileSiteKeyFor } from "~/lib/turnstile.server";
import { useIsHydrated } from "~/lib/use-is-hydrated";
import type { TripPlanState } from "~/lib/use-trip-plan";

import type { Route } from "./+types/plan";

interface PlanToStartFrom extends PlanContent {
  id: string;
  updatedAt: string;
}

/** A saved plan to start from (`?from=<plan id>`, from "Edit a copy"), if it's a plan for this route. */
async function startingPlanFrom(request: Request, routeId: string): Promise<PlanToStartFrom | null> {
  const fromPlanId = new URL(request.url).searchParams.get("from");
  const stored = fromPlanId ? await findStoredPlan(fromPlanId) : null;
  if (!fromPlanId || !stored) return null;
  const planRouteId = stored.plan.route.id === routeId ? routeId : (await findRouteById(stored.plan.route.id))?.id;
  if (planRouteId !== routeId) return null;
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

/** Says the trip is the one left unsaved last time, with a way to start afresh. */
function RestoredDraft({ draft, onStartAfresh }: { draft: PlannerDraft; onStartAfresh: () => void }) {
  return (
    <section
      aria-label="Unsaved trip"
      className="space-y-2 rounded-lg bg-stone-100 p-3 text-sm text-stone-800 print:hidden"
    >
      <p>{`This is the trip you were planning on ${formatLocalDate(draft.keptAt)}, as you left it. It isn't saved yet.`}</p>
      <button type="button" onClick={onStartAfresh} className={LINK_BUTTON_CLASS_NAME}>
        Start afresh
      </button>
    </section>
  );
}

/** Keeps the trip as a draft as it changes. */
function KeptAsDraft({ draftKey, plan }: { draftKey: string; plan: TripPlanState }) {
  const content = useMemo(() => ({ inputs: plan.inputs, starred: plan.starred }), [plan.inputs, plan.starred]);
  useKeptAsDraft(draftKey, content);
  return null;
}

/**
 * The planner, in the browser, starting from the trip left unsaved last time if there is one (`planner-draft.ts`),
 * read as it opens. "Start afresh" forgets it and opens the planner again, from the saved plan it was started from,
 * or else the route's suggested days.
 */
function PlannerWithDraft({ draftKey, onStartAfresh }: { draftKey: string; onStartAfresh: () => void }) {
  const { route, startingPlan, turnstileSiteKey, pageUrl } = useLoaderData<typeof loader>();
  const [restoredDraft] = useState(() => readPlannerDraft(draftKey, route.distanceM / 1000));
  return (
    <TripPlanner
      route={route}
      startingPlan={restoredDraft ?? startingPlan}
      pageUrl={pageUrl}
      renderHeading={() => (
        <>
          {PLANNER_HEADING}
          {restoredDraft && <RestoredDraft draft={restoredDraft} onStartAfresh={onStartAfresh} />}
        </>
      )}
      renderFooter={(plan) => (
        <>
          <KeptAsDraft draftKey={draftKey} plan={plan} />
          <SavePlan
            routeId={route.id}
            inputs={plan.inputs}
            starred={plan.starred}
            turnstileSiteKey={turnstileSiteKey}
            onSaved={() => forgetPlannerDraft(draftKey)}
          />
        </>
      )}
    />
  );
}

export default function PlanTrip() {
  const { route, startingPlan, pageUrl } = useLoaderData<typeof loader>();
  const [searchParams] = useSearchParams();
  const account = useAccount();
  const accountId = account.canSignIn ? (account.signedIn?.accountId ?? null) : null;
  const draftKey = plannerDraftKey(accountId, route.id, startingPlan ? searchParams.get("from") : null);
  const [fresh, setFresh] = useState(0);
  // Drafts live in the browser, so the planner reads them once the page has hydrated. Until then it's loading anyway.
  if (!useIsHydrated()) {
    return (
      <TripPlanner
        key={draftKey}
        route={route}
        startingPlan={startingPlan}
        pageUrl={pageUrl}
        renderHeading={() => PLANNER_HEADING}
      />
    );
  }
  return (
    <PlannerWithDraft
      key={`${draftKey} ${fresh}`}
      draftKey={draftKey}
      onStartAfresh={() => {
        forgetPlannerDraft(draftKey);
        setFresh((count) => count + 1);
      }}
    />
  );
}
