import { type ReactNode, useMemo, useState } from "react";

import { HikingMap } from "~/components/HikingMap";
import { PlannedDays } from "~/components/planner/PlannedDays";
import { PlanPage, usePointing } from "~/components/planner/PlanPage";
import { TripExports } from "~/components/planner/TripExports";
import { TripSettings } from "~/components/planner/TripSettings";
import { ElevationProfileChart } from "~/components/route-page/ElevationProfileChart";
import { formatDate } from "~/lib/format";
import { forgetPlannerDraft, type PlannerDraft, readPlannerDraft, useKeptPlannerDraft } from "~/lib/planner-draft";
import type { RouteDetail } from "~/lib/route-data";
import type { PlanContent } from "~/lib/saved-plan";
import { plannedTripGpx } from "~/lib/trip-gpx";
import { tripOverlayOfDays } from "~/lib/trip-overlay";
import { profileBandsOf, tripTitle } from "~/lib/trip-summary";
import { useRouteLines } from "~/lib/use-route-lines";
import { type RouteProfile, useRouteProfile } from "~/lib/use-route-profile";
import { type TripPlanState, useTripPlan } from "~/lib/use-trip-plan";

interface TripPlannerProps {
  route: RouteDetail;
  startingPlan: PlanContent | null;
  /** The page's own address, for the GPX file. */
  pageUrl: string;
  /** The panel's heading, given the trip once the route's profile has loaded (null until then). */
  renderHeading: (plan: TripPlanState | null) => ReactNode;
  /** What follows the trip, such as saving it as a new plan. */
  renderFooter?: (plan: TripPlanState) => ReactNode;
  /**
   * Where the unsaved trip is kept in the browser (`planner-draft.ts`), for a trip not yet saved to a link of its own:
   * the planner starts from the draft kept there, if there is one, and keeps each change.
   */
  draftKey?: string;
}

/** Says the trip is the one left unsaved last time, with a way to start afresh. */
function RestoredDraft({ draft, onStartAfresh }: { draft: PlannerDraft; onStartAfresh: () => void }) {
  return (
    <section
      aria-label="Unsaved trip"
      className="space-y-2 rounded-lg bg-stone-100 p-3 text-sm text-stone-800 print:hidden"
    >
      <p>{`This is the trip you were planning on ${formatDate(draft.keptAt)}, as you left it. It isn't saved yet.`}</p>
      <button type="button" onClick={onStartAfresh} className="font-semibold text-accent-700 underline">
        Start afresh
      </button>
    </section>
  );
}

function LoadedTripPlanner({
  route,
  routeProfile,
  startingPlan,
  pageUrl,
  renderHeading,
  renderFooter,
  draftKey,
  onStartAfresh,
}: TripPlannerProps & { routeProfile: RouteProfile; onStartAfresh: () => void }) {
  // Read once the profile has loaded, which is only ever in the browser.
  const [restoredDraft] = useState(() => (draftKey ? readPlannerDraft(draftKey) : null));
  const plan = useTripPlan(route, routeProfile, restoredDraft ?? startingPlan);
  const content = useMemo(() => ({ inputs: plan.inputs, starred: plan.starred }), [plan.inputs, plan.starred]);
  useKeptPlannerDraft(draftKey ?? null, content);
  const routesOnMap = useMemo(() => [route], [route]);
  const routeLines = useRouteLines(routesOnMap);
  const { pointedDistanceM, lastPointedKm, pointAt } = usePointing(route.slug);
  const { profile, locator } = routeProfile;
  const tripOverlay = useMemo(() => (locator ? tripOverlayOfDays(plan.days, locator) : null), [plan.days, locator]);
  const profileBands = useMemo(() => profileBandsOf(plan.days), [plan.days]);

  return (
    <PlanPage
      route={route}
      heading={renderHeading(plan)}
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
      {restoredDraft && <RestoredDraft draft={restoredDraft} onStartAfresh={onStartAfresh} />}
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
      {renderFooter?.(plan)}
    </PlanPage>
  );
}

/**
 * The trip planner (PLAN A4.2) for a route, starting from a saved plan or the route's suggested days, once the route's
 * profile has loaded: the settings, the days, the map and the exports, and whatever the page does with the trip.
 */
export function TripPlanner(props: TripPlannerProps) {
  const { route, renderHeading, draftKey } = props;
  const routeProfile = useRouteProfile(route.slug);
  // Starting afresh forgets the draft and starts the planner again, from the route's suggested days.
  const [fresh, setFresh] = useState(0);
  const startAfresh = () => {
    if (draftKey) forgetPlannerDraft(draftKey);
    setFresh((count) => count + 1);
  };
  if (routeProfile) {
    return <LoadedTripPlanner key={fresh} {...props} routeProfile={routeProfile} onStartAfresh={startAfresh} />;
  }
  return (
    <PlanPage
      route={route}
      heading={renderHeading(null)}
      profileChart={<div className="h-40 animate-pulse rounded-md bg-stone-100" />}
      map={<HikingMap focusBounds={route.bbox} />}
    >
      <output className="block text-sm text-stone-700">Planning your trip…</output>
    </PlanPage>
  );
}
