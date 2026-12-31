import { type ReactNode, useMemo } from "react";

import { SECONDARY_BUTTON_CLASS_NAME } from "~/components/button-styles";
import { FoldGroup } from "~/components/Fold";
import { HikingMap } from "~/components/HikingMap";
import { PlannedDays } from "~/components/planner/PlannedDays";
import { PlanPage, PlanProfile } from "~/components/planner/PlanPage";
import { TripExports } from "~/components/planner/TripExports";
import { TripSettings } from "~/components/planner/TripSettings";
import { ElevationProfileChart } from "~/components/route-page/ElevationProfileChart";
import type { PlaceAlongRoute } from "~/lib/place-data";
import type { BoundingBox, RouteDetail, RouteLines } from "~/lib/route-data";
import type { RouteLocator } from "~/lib/route-measure";
import type { PlanContent } from "~/lib/saved-plan";
import { plannedTripGpx } from "~/lib/trip-gpx";
import { type TripOverlay, tripOverlayOfDays } from "~/lib/trip-overlay";
import { profileBandsOf, tripTitle } from "~/lib/trip-summary";
import { type PointingStore, usePointedDistanceM, usePointingStore } from "~/lib/use-pointing";
import { useRouteLines } from "~/lib/use-route-lines";
import { type RouteProfile, useRouteProfile } from "~/lib/use-route-profile";
import { type TripPlanState, useTripPlan } from "~/lib/use-trip-plan";
import type { ElevationProfile } from "~/lib/walking-time";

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

function PlannerProfileChart({
  profile,
  days,
  pointingStore,
}: {
  profile: ElevationProfile;
  days: { fromM: number; toM: number }[];
  pointingStore: PointingStore;
}) {
  const pointedDistanceM = usePointedDistanceM(pointingStore);
  return (
    <ElevationProfileChart
      profile={profile}
      highlightDistanceM={pointedDistanceM}
      onHighlight={pointingStore.pointAt}
      days={days}
    />
  );
}

function PlannerMap({
  focusBounds,
  routeLines,
  locator,
  places,
  tripOverlay,
  pointingStore,
}: {
  focusBounds: BoundingBox;
  routeLines: RouteLines | null;
  locator: RouteLocator | null;
  places: PlaceAlongRoute[];
  tripOverlay: TripOverlay | null;
  pointingStore: PointingStore;
}) {
  const pointedDistanceM = usePointedDistanceM(pointingStore);
  return (
    <HikingMap
      focusBounds={focusBounds}
      routeLines={routeLines}
      highlightedPosition={locator && pointedDistanceM !== null ? locator.positionAt(pointedDistanceM) : null}
      onRoutePointed={(position) =>
        pointingStore.pointAt(locator && position ? locator.distanceNearest(position) : null)
      }
      places={places}
      tripOverlay={tripOverlay}
    />
  );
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
  const pointingStore = usePointingStore(route.slug);
  const { profile, locator } = routeProfile;
  const tripOverlay = useMemo(() => (locator ? tripOverlayOfDays(plan.days, locator) : null), [plan.days, locator]);
  const profileBands = useMemo(() => profileBandsOf(plan.days), [plan.days]);

  return (
    <PlanPage
      route={route}
      heading={renderHeading(plan)}
      footer={renderFooter?.(plan)}
      map={
        <PlannerMap
          focusBounds={route.bbox}
          routeLines={routeLines}
          locator={locator}
          places={plan.placesOnMap}
          tripOverlay={tripOverlay}
          pointingStore={pointingStore}
        />
      }
    >
      <TripSettings route={route} plan={plan} pointingStore={pointingStore} />
      <PlanProfile>
        <PlannerProfileChart profile={profile} days={profileBands} pointingStore={pointingStore} />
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
  const { profile: routeProfile, status, retry } = useRouteProfile(route.slug);
  if (routeProfile) return <LoadedTripPlanner {...props} routeProfile={routeProfile} />;
  if (status === "failed") {
    return (
      <PlanPage route={route} heading={renderHeading(null)} map={<HikingMap focusBounds={route.bbox} />}>
        <div role="alert" className="space-y-3 rounded-lg bg-red-50 p-4 text-sm text-red-900">
          <p>Couldn&apos;t load the route&apos;s elevation profile, which the planner needs to split the trip.</p>
          <button type="button" onClick={retry} className={SECONDARY_BUTTON_CLASS_NAME}>
            Try again
          </button>
        </div>
      </PlanPage>
    );
  }
  return (
    <PlanPage route={route} heading={renderHeading(null)} map={<HikingMap focusBounds={route.bbox} />}>
      <output className="block text-sm text-stone-700">Planning your trip…</output>
      <div className="h-40 animate-pulse rounded-md bg-stone-100" />
    </PlanPage>
  );
}
