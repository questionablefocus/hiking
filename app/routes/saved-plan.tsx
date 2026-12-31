import { useMemo, useState } from "react";
import { data, Form, isRouteErrorResponse, Link, redirect, useLoaderData, useLocation } from "react-router";

import { HikingMap } from "~/components/HikingMap";
import { PlanPage } from "~/components/planner/PlanPage";
import { PlanSummary } from "~/components/planner/PlanSummary";
import { TripExports } from "~/components/planner/TripExports";
import { ElevationProfileChart } from "~/components/route-page/ElevationProfileChart";
import { TextLink } from "~/components/TextLink";
import { TextPage } from "~/components/TextPage";
import { signInPath, useAccount } from "~/lib/account";
import { SAVED_PLAN_CACHE_CONTROL } from "~/lib/cache-control";
import { useDistanceUnits } from "~/lib/distance-units";
import { formatDate, formatDistance } from "~/lib/format";
import { placeName } from "~/lib/place-data";
import { isWithinPlanCreationLimit } from "~/lib/plan-creation-limit.server";
import { planExists, showsPlan } from "~/lib/plan-existence.server";
import { copyPlanTo, deleteOwnedPlan, findStoredPlan, renderSavedPlan } from "~/lib/saved-plans.server";
import { sessionContext } from "~/lib/session-context";
import { requireSignedInPostFromThisSite } from "~/lib/signed-in-post.server";
import { plannedTripGpx } from "~/lib/trip-gpx";
import { tripOverlayOfDays } from "~/lib/trip-overlay";
import {
  type DayOutline,
  dayStatsOf,
  outlinesWithEffort,
  placeFromStarred,
  type StarredPlace,
  starredByNight,
} from "~/lib/trip-plan";
import { formatTripSummary, profileBandsOf, tripTitle, tripTotalsOf } from "~/lib/trip-summary";
import { useRouteLines } from "~/lib/use-route-lines";
import { useRouteProfile } from "~/lib/use-route-profile";

import type { Route } from "./+types/saved-plan";

/** How many starred places a link preview names before "and N more". */
const PLACES_NAMED_IN_DESCRIPTION = 4;

/**
 * Who's looking at the plan: its `owner` (it's in their My plans, and theirs to edit and delete), a signed-in `visitor`
 * (who can save a copy), or someone `signed-out`, whose page is the same as everyone's, so the page cache can keep it.
 */
type Viewer = "owner" | "visitor" | "signed-out";

function viewerOf(ownerAccountId: string | null, accountId: string | undefined): Viewer {
  if (!accountId) return "signed-out";
  return ownerAccountId === accountId ? "owner" : "visitor";
}

export async function loader({ params, request, context }: Route.LoaderArgs) {
  const stored = await findStoredPlan(params.id);
  const rendered = stored ? await renderSavedPlan(stored.plan) : null;
  if (!stored || !rendered) throw data(null, { status: 404 });
  return data(
    {
      id: params.id,
      saved: stored.plan,
      viewer: viewerOf(stored.ownerAccountId, context.get(sessionContext)?.accountId),
      route: rendered.route,
      days: rendered.days,
      pageUrl: new URL(`/plans/${params.id}`, request.url).href,
    },
    { headers: { "Cache-Control": SAVED_PLAN_CACHE_CONTROL, ...showsPlan(params.id, stored.updatedAt) } },
  );
}

export function headers({ loaderHeaders }: Route.HeadersArgs): Headers {
  return loaderHeaders;
}

/** "Delete plan": the owner's own plan, once confirmed, so its link stops working for everyone. */
async function deletePlan(planId: string, accountId: string, form: FormData): Promise<Response> {
  if (form.get("confirm") !== "yes")
    throw data("Tick the box to confirm you want to delete the plan.", { status: 400 });
  if (await deleteOwnedPlan(planId, accountId)) return redirect("/my-plans");
  if (await planExists(planId)) throw data("Only the plan's owner can delete it.", { status: 403 });
  throw data(null, { status: 404 });
}

/** "Save a copy to My plans": copies the plan, as it is, to the person's account and opens the copy for editing. */
async function saveACopy(planId: string, accountId: string): Promise<Response> {
  if (!(await isWithinPlanCreationLimit({ accountId }))) {
    throw data("Too many plans saved just now. Try again in a minute.", { status: 429 });
  }
  const copyId = await copyPlanTo(planId, accountId);
  if (!copyId) throw data(null, { status: 404 });
  return redirect(`/plans/${copyId}/edit`);
}

/** A signed-in person's changes to a plan, from its page: deleting their own, or saving a copy of anyone's. */
export async function action({ params, request, context }: Route.ActionArgs) {
  const session = requireSignedInPostFromThisSite(request, context);
  const form = await request.formData();
  switch (form.get("intent")) {
    case "delete":
      return deletePlan(params.id, session.accountId, form);
    case "save-copy":
      return saveACopy(params.id, session.accountId);
    default:
      throw data("That isn't something you can do to a plan.", { status: 400 });
  }
}

/**
 * One sentence for link previews: length and a few of the places starred. In km (the server can't know units). The
 * walking time needs the profile, which the server doesn't read.
 */
function tripDescription(days: DayOutline[], starred: StarredPlace[]): string {
  const { distanceM } = tripTotalsOf(days);
  const facts = `${formatDistance(distanceM, "km")} in ${days.length} days.`;
  if (starred.length === 0) return facts;
  const named = starred.slice(0, PLACES_NAMED_IN_DESCRIPTION).map((place) => placeName(place, "km"));
  const more = starred.length - named.length;
  return `${facts} Places to consider: ${named.join(", ")}${more > 0 ? ` and ${more} more` : ""}.`;
}

export function meta({ loaderData }: Route.MetaArgs): Route.MetaDescriptors {
  if (!loaderData) return [{ title: "Plan not found · Hiking" }];
  const { days, saved, route, pageUrl } = loaderData;
  const title = tripTitle(days, route.name);
  const description = tripDescription(days, saved.starred);
  return [
    { title: `${title} · Hiking` },
    { name: "description", content: description },
    { property: "og:type", content: "website" },
    { property: "og:site_name", content: "Hiking" },
    { property: "og:title", content: title },
    { property: "og:description", content: description },
    { property: "og:url", content: pageUrl },
    { tagName: "link", rel: "canonical", href: pageUrl },
  ];
}

const SECONDARY_BUTTON_CLASS_NAME =
  "flex min-h-11 flex-1 items-center justify-center rounded-lg border border-stone-300 px-3 font-semibold text-stone-800 hover:bg-stone-100";
const DELETE_BUTTON_CLASS_NAME =
  "flex min-h-11 items-center justify-center rounded-lg border border-red-700 px-3 font-semibold text-red-700 hover:bg-red-50";

/** Deleting your own plan, behind a confirmation tick. */
function DeletePlan() {
  return (
    <details className="text-sm text-stone-700">
      <summary className="cursor-pointer font-semibold text-stone-800">Delete this plan</summary>
      <Form method="post" className="mt-2 space-y-2">
        <input type="hidden" name="intent" value="delete" />
        <label className="flex items-start gap-2">
          <input type="checkbox" name="confirm" value="yes" required className="mt-1" />
          Yes, delete it. Its link will stop working for everyone.
        </label>
        <button type="submit" className={DELETE_BUTTON_CLASS_NAME}>
          Delete plan
        </button>
      </Form>
    </details>
  );
}

const PRIMARY_BUTTON_CLASS_NAME =
  "flex min-h-11 flex-1 items-center justify-center rounded-lg bg-accent-700 px-3 font-semibold text-white hover:bg-accent-800";

/**
 * What the person looking can do with the plan: its owner edits it at its own link; anyone else saves a copy of their
 * own (signing in first, where signing in is on). Where signing in is off, nobody owns a plan, and "Edit a copy" opens
 * the planner from it, as before accounts.
 */
function PlanAction({ viewer, planId, routeSlug }: { viewer: Viewer; planId: string; routeSlug: string }) {
  const account = useAccount();
  if (viewer === "owner") {
    return (
      <Link to={`/plans/${planId}/edit`} className={PRIMARY_BUTTON_CLASS_NAME}>
        Edit plan
      </Link>
    );
  }
  if (viewer === "visitor") {
    return (
      <Form method="post" className="flex flex-1">
        <input type="hidden" name="intent" value="save-copy" />
        <button type="submit" className={PRIMARY_BUTTON_CLASS_NAME}>
          Save a copy to My plans
        </button>
      </Form>
    );
  }
  if (account.canSignIn) {
    return (
      <Link to={signInPath(`/plans/${planId}`)} reloadDocument className={PRIMARY_BUTTON_CLASS_NAME}>
        Sign in to save a copy
      </Link>
    );
  }
  return (
    <Link to={`/routes/${routeSlug}/plan?from=${planId}`} className={PRIMARY_BUTTON_CLASS_NAME}>
      Edit a copy
    </Link>
  );
}

/** The owner's own plan: in their My plans, and theirs to delete. */
function OwnPlan() {
  return (
    <div className="space-y-2 print:hidden">
      <p className="text-sm text-stone-700">
        In <TextLink href="/my-plans">My plans</TextLink>
      </p>
      <DeletePlan />
    </div>
  );
}

function CopyLinkButton({ url }: { url: string }) {
  const [isCopied, setIsCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={() => navigator.clipboard.writeText(url).then(() => setIsCopied(true))}
      className={SECONDARY_BUTTON_CLASS_NAME}
    >
      {isCopied ? "Link copied" : "Copy link"}
    </button>
  );
}

export default function SavedPlan() {
  const { id, saved, viewer, route, days: outlines, pageUrl } = useLoaderData<typeof loader>();
  const [units] = useDistanceUnits();
  const routesOnMap = useMemo(() => [route], [route]);
  const routeLines = useRouteLines(routesOnMap);
  const routeProfile = useRouteProfile(route.slug);
  // Each day's climb and walking time, once the profile has loaded in the browser; until then, the plan's own outline.
  const dayStats = useMemo(
    () => (routeProfile ? dayStatsOf(routeProfile.profile, saved.inputs) : null),
    [routeProfile, saved],
  );
  const days: DayOutline[] = useMemo(
    () => (dayStats ? outlinesWithEffort(outlines, dayStats) : outlines),
    [dayStats, outlines],
  );
  const locator = routeProfile?.locator ?? null;
  const starred = useMemo(() => starredByNight(saved.inputs.days, saved.starred), [saved]);
  const tripOverlay = useMemo(() => (locator ? tripOverlayOfDays(days, locator) : null), [days, locator]);
  const markers = useMemo(() => saved.starred.map(placeFromStarred), [saved]);
  const profileBands = useMemo(() => profileBandsOf(days), [days]);
  const [highlightDistanceM, setHighlightDistanceM] = useState<number | null>(null);
  const title = tripTitle(days, route.name);

  return (
    <PlanPage
      route={route}
      heading={
        <>
          <h2 className="text-2xl font-bold text-stone-900">{title}</h2>
          <p className="text-sm text-stone-700">{formatTripSummary(days, units)}</p>
          <p className="text-sm text-stone-700">{`Saved ${formatDate(saved.updatedAt)}`}</p>
        </>
      }
      profileChart={
        routeProfile && (
          <ElevationProfileChart
            profile={routeProfile.profile}
            highlightDistanceM={highlightDistanceM}
            onHighlight={setHighlightDistanceM}
            days={profileBands}
          />
        )
      }
      map={
        <HikingMap
          focusBounds={route.bbox}
          routeLines={routeLines}
          highlightedPosition={locator && highlightDistanceM !== null ? locator.positionAt(highlightDistanceM) : null}
          onRoutePointed={(position) =>
            setHighlightDistanceM(locator && position ? locator.distanceNearest(position) : null)
          }
          places={markers}
          tripOverlay={tripOverlay}
        />
      }
    >
      <div className="flex gap-2 print:hidden">
        <CopyLinkButton url={pageUrl} />
        <PlanAction viewer={viewer} planId={id} routeSlug={route.slug} />
      </div>
      {viewer === "owner" && <OwnPlan />}
      <PlanSummary days={days} starred={starred} />
      {routeProfile && locator && dayStats && (
        <TripExports
          slug={route.slug}
          gpxFor={(form) =>
            plannedTripGpx({
              title,
              pageUrl,
              days: dayStats,
              starred,
              profile: routeProfile.profile,
              locator,
              form,
              generatedAt: new Date(),
            })
          }
        />
      )}
    </PlanPage>
  );
}

/**
 * A plan link that leads nowhere (the plan was deleted by its owner, or there never was one), or a change to the plan
 * that couldn't be made, with what to do about it.
 */
export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  const { pathname } = useLocation();
  if (!isRouteErrorResponse(error)) throw error;
  if (error.status === 404) {
    return (
      <TextPage>
        <h2 className="text-2xl font-bold text-stone-900">This plan was deleted, or doesn&apos;t exist</h2>
        <p>Its owner may have deleted it, or the link may be wrong.</p>
        <p>
          <TextLink href="/">Find a route to plan a trip on</TextLink>
        </p>
      </TextPage>
    );
  }
  return (
    <TextPage>
      <h2 className="text-2xl font-bold text-stone-900">That didn&apos;t work</h2>
      <p>{typeof error.data === "string" ? error.data : "Something went wrong. Please try again."}</p>
      <p>
        <TextLink href={pathname} reloadDocument>
          Back to the plan
        </TextLink>
      </p>
    </TextPage>
  );
}
