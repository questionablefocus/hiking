import { type ReactNode, useMemo } from "react";

import { FoldGroup } from "~/components/Fold";
import { HikingMap } from "~/components/HikingMap";
import { PlannedDays } from "~/components/planner/PlannedDays";
import { PlanPage, PlanProfile, usePointing } from "~/components/planner/PlanPage";
import { TripExports } from "~/components/planner/TripExports";
import { TripSettings } from "~/components/planner/TripSettings";
import { ElevationProfileChart } from "~/components/route-page/ElevationProfileChart";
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
  /** The next step, kept in view at the panel's foot: saving it as a new plan, or being done editing it. */
  renderFooter?: (plan: TripPlanState) => ReactNode;
}

function LoadedTripPlanner({
  route,
  routeProfile,
  startingPlan,
  pageUrl,
  renderHeading,
  renderFooter,
}: TripPlannerProps & { routeProfile: RouteProfile }) {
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
      heading={renderHeading(plan)}
      footer={renderFooter?.(plan)}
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
      <PlanProfile>
        <ElevationProfileChart
          profile={profile}
          highlightDistanceM={pointedDistanceM}
          onHighlight={pointAt}
          days={profileBands}
        />
      </PlanProfile>
      <PlannedDays plan={plan} profile={profile} />
      {locator && (
        <FoldGroup>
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
        </FoldGroup>
      )}
    </PlanPage>
  );
}

/**
 * The trip planner (PLAN A4.2) for a route, starting from a saved plan or the days chosen for new plans in settings,
 * once the route's profile has loaded: the settings, the days, the map and the exports, and whatever the page does with
 * the trip.
 */
export function TripPlanner(props: TripPlannerProps) {
  const { route, renderHeading } = props;
  const routeProfile = useRouteProfile(route.slug);
  if (routeProfile) return <LoadedTripPlanner {...props} routeProfile={routeProfile} />;
  return (
    <PlanPage route={route} heading={renderHeading(null)} map={<HikingMap focusBounds={route.bbox} />}>
      <output className="block text-sm text-stone-700">Planning your trip…</output>
      <div className="h-40 animate-pulse rounded-md bg-stone-100" />
    </PlanPage>
  );
}
