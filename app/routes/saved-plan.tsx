import type { Session } from "@questionablefocus/auth-client";
import { useMemo } from "react";
import { data, isRouteErrorResponse, redirect, useLoaderData, useLocation } from "react-router";

import { SECONDARY_BUTTON_CLASS_NAME } from "~/components/button-styles";
import { FoldGroup } from "~/components/Fold";
import { HikingMap } from "~/components/HikingMap";
import { PlanPage, PlanProfile } from "~/components/planner/PlanPage";
import { PlanSummary } from "~/components/planner/PlanSummary";
import { TripExports } from "~/components/planner/TripExports";
import {
  CopyLinkButton,
  DeletePlan,
  LeavePlan,
  OwnPlan,
  PlanAction,
  SharedPlan,
  WhoCanSeeIt,
} from "~/components/plans/PlanControls";
import { PlanLabel } from "~/components/plans/PlanLabel";
import { ElevationProfileChart } from "~/components/route-page/ElevationProfileChart";
import { TextLink } from "~/components/TextLink";
import { TextPage } from "~/components/TextPage";
import { isSignInOn } from "~/lib/auth.server";
import { SAVED_PLAN_CACHE_CONTROL } from "~/lib/cache-control";
import { useDistanceUnits } from "~/lib/distance-units";
import { formatDate, formatDistance } from "~/lib/format";
import { placeName } from "~/lib/place-data";
import { isWithinPlanCreationLimit } from "~/lib/plan-creation-limit.server";
import { isWithinPlanEditLimit } from "~/lib/plan-edit-limit.server";
import { planExists, showsPlan } from "~/lib/plan-pages.server";
import { type PlanSharing, planPersonOf } from "~/lib/plan-people";
import { closePlanRoom, disconnectFromPlanRoom } from "~/lib/plan-rooms.server";
import { collaboratorsOn, leavePlan, removeCollaborator, setInviteLink } from "~/lib/plan-sharing.server";
import { planLabel, viewerOf } from "~/lib/plan-viewer";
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
import { usePointing } from "~/lib/use-pointing";
import { useRouteLines } from "~/lib/use-route-lines";
import { useRouteProfile } from "~/lib/use-route-profile";

import type { Route } from "./+types/saved-plan";

/** How many starred places a link preview names before "and N more". */
const PLACES_NAMED_IN_DESCRIPTION = 4;

export async function loader({ params, request, context }: Route.LoaderArgs) {
  const session = context.get(sessionContext);
  const stored = await findStoredPlan(params.id, session?.accountId ?? null);
  const rendered = stored ? await renderSavedPlan(stored.plan) : null;
  if (!stored || !rendered) throw data(null, { status: 404 });
  const viewer = viewerOf(stored, session?.accountId);
  const sharing: PlanSharing | null =
    viewer === "owner" ? { inviteToken: stored.inviteToken, collaborators: await collaboratorsOn(params.id) } : null;
  return data(
    {
      id: params.id,
      saved: stored.plan,
      viewer,
      label: planLabel(viewer, stored, await isSignInOn()),
      sharing,
      route: rendered.route,
      days: rendered.days,
      siteOrigin: new URL(request.url).origin,
      pageUrl: new URL(`/plans/${params.id}`, request.url).href,
    },
    { headers: { "Cache-Control": SAVED_PLAN_CACHE_CONTROL, ...showsPlan(params.id, stored.updatedAt) } },
  );
}

export function headers({ loaderHeaders }: Route.HeadersArgs): Headers {
  return loaderHeaders;
}

function requireConfirmed(form: FormData, change: string): void {
  if (form.get("confirm") !== "yes") throw data(`Tick the box to confirm you want to ${change}.`, { status: 400 });
}

/** Changes to who's on a plan write rows like edits do, so they share the edits' rate limit. */
async function requireWithinEditLimit(accountId: string): Promise<void> {
  if (!(await isWithinPlanEditLimit(accountId))) {
    throw data("Too many changes just now. Try again in a minute.", { status: 429 });
  }
}

/** "Delete plan": the owner's own plan, once confirmed, so its link stops working for everyone. */
async function deletePlan(planId: string, accountId: string, form: FormData): Promise<Response> {
  requireConfirmed(form, "delete the plan");
  if (await deleteOwnedPlan(planId, accountId)) {
    await closePlanRoom(planId);
    return redirect("/my-plans");
  }
  if (await planExists(planId)) throw data("Only the plan's owner can delete it.", { status: 403 });
  throw data(null, { status: 404 });
}

/** "Save a copy to My plans": copies the plan, as it is, to the person's account and opens the copy for editing. */
async function saveACopy(planId: string, session: Session): Promise<Response> {
  if (!(await isWithinPlanCreationLimit({ accountId: session.accountId }))) {
    throw data("Too many plans saved just now. Try again in a minute.", { status: 429 });
  }
  const copyId = await copyPlanTo(planId, planPersonOf(session));
  if (!copyId) throw data(null, { status: 404 });
  return redirect(`/plans/${copyId}/edit`);
}

/** The owner's invite link: on (a new one, which stops any old one working) or off. */
async function setInvite(planId: string, accountId: string, on: boolean): Promise<Response> {
  await requireWithinEditLimit(accountId);
  if (!(await setInviteLink(planId, accountId, on))) {
    throw data("Only the plan's owner can invite people to edit it.", { status: 403 });
  }
  return redirect(`/plans/${planId}`);
}

/** The owner takes someone off the plan (named by the form's handle and when they joined). */
async function removePerson(planId: string, accountId: string, form: FormData): Promise<Response> {
  const handle = Number(form.get("person"));
  const joinedAt = form.get("joined");
  if (!Number.isSafeInteger(handle) || typeof joinedAt !== "string") {
    throw data("That isn't someone on this plan.", { status: 400 });
  }
  await requireWithinEditLimit(accountId);
  const removedAccountId = await removeCollaborator(planId, accountId, { handle, joinedAt });
  if (removedAccountId) {
    await disconnectFromPlanRoom(planId, removedAccountId);
    return redirect(`/plans/${planId}`);
  }
  if (
    viewerOf((await findStoredPlan(planId)) ?? { ownerAccountId: null, isCollaborator: false }, accountId) !== "owner"
  ) {
    throw data("Only the plan's owner can remove people from it.", { status: 403 });
  }
  // They'd gone already (left, or removed from another tab).
  return redirect(`/plans/${planId}`);
}

/** "Leave this plan": a collaborator's, once confirmed. */
async function leave(planId: string, accountId: string, form: FormData): Promise<Response> {
  requireConfirmed(form, "leave the plan");
  await requireWithinEditLimit(accountId);
  if (!(await leavePlan(planId, accountId))) throw data("You aren't on this plan.", { status: 400 });
  await disconnectFromPlanRoom(planId, accountId);
  return redirect("/my-plans");
}

/**
 * A signed-in person's changes to a plan, from its page: its owner deletes it or changes who it's shared with; a
 * collaborator leaves it; anyone saves a copy.
 */
export async function action({ params, request, context }: Route.ActionArgs) {
  const session = requireSignedInPostFromThisSite(request, context);
  const form = await request.formData();
  switch (form.get("intent")) {
    case "delete":
      return deletePlan(params.id, session.accountId, form);
    case "save-copy":
      return saveACopy(params.id, session);
    case "invite-on":
      return setInvite(params.id, session.accountId, true);
    case "invite-off":
      return setInvite(params.id, session.accountId, false);
    case "remove":
      return removePerson(params.id, session.accountId, form);
    case "leave":
      return leave(params.id, session.accountId, form);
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
  const facts = `${formatDistance(distanceM, "km")} in ${days.length} ${days.length === 1 ? "day" : "days"}.`;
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

export default function SavedPlan() {
  const {
    id,
    saved,
    viewer,
    label,
    sharing,
    route,
    days: outlines,
    siteOrigin,
    pageUrl,
  } = useLoaderData<typeof loader>();
  const [units] = useDistanceUnits();
  const routesOnMap = useMemo(() => [route], [route]);
  const routeLines = useRouteLines(routesOnMap);
  const { profile: routeProfile, status: profileStatus, retry: retryProfile } = useRouteProfile(route.slug);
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
  const { pointedDistanceM: highlightDistanceM, pointAt: setHighlightDistanceM } = usePointing(id);
  const title = tripTitle(days, route.name);

  return (
    <PlanPage
      route={route}
      heading={
        <>
          <PlanLabel label={label} viewer={viewer} />
          <h2 className="text-2xl font-bold text-stone-900">{title}</h2>
          <p className="text-sm text-stone-700">{formatTripSummary(days, units)}</p>
          <p className="text-sm text-stone-700">{`Saved ${formatDate(saved.updatedAt)}`}</p>
        </>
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
      <div className="space-y-1 print:hidden">
        <div className="flex gap-2">
          <CopyLinkButton url={pageUrl} />
          <PlanAction viewer={viewer} planId={id} routeSlug={route.slug} />
        </div>
        <WhoCanSeeIt viewer={viewer} />
      </div>
      {viewer === "owner" && sharing && <OwnPlan planId={id} sharing={sharing} siteOrigin={siteOrigin} />}
      {viewer === "collaborator" && <SharedPlan />}
      {routeProfile ? (
        <PlanProfile>
          <ElevationProfileChart
            profile={routeProfile.profile}
            highlightDistanceM={highlightDistanceM}
            onHighlight={setHighlightDistanceM}
            days={profileBands}
          />
        </PlanProfile>
      ) : profileStatus === "failed" ? (
        <PlanProfile>
          <div role="alert" className="space-y-2 rounded-md bg-red-50 p-3 text-sm text-red-900">
            <p>Couldn&apos;t load the elevation profile, climbing stats or GPX export.</p>
            <button type="button" onClick={retryProfile} className={`${SECONDARY_BUTTON_CLASS_NAME} bg-white`}>
              Try again
            </button>
          </div>
        </PlanProfile>
      ) : null}
      <PlanSummary days={days} starred={starred} />
      <FoldGroup>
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
        {viewer === "owner" && <DeletePlan />}
        {viewer === "collaborator" && <LeavePlan />}
      </FoldGroup>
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
