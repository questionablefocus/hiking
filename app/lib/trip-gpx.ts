import { PLACE_CATEGORY_LABELS } from "./place-data";
import { escapeXml, gpxDocument, track, trackSegment } from "./route-gpx";
import { heightAt, type RouteLocator } from "./route-measure";
import type { PlaceOnTrip, TripPlan, WalkingDay } from "./trip-planner";
import type { ElevationProfile } from "./walking-time";
import { isWebLink } from "./web-links";

/** One track for the whole trip, or one track per walking day. Both mark each night with a waypoint. */
export type TripGpxForm = "one-track" | "track-per-day";

export interface TripGpxInput {
  title: string;
  pageUrl: string;
  plan: TripPlan;
  profile: ElevationProfile;
  locator: RouteLocator;
  form: TripGpxForm;
  generatedAt: Date;
}

function walkingDaysOf(plan: TripPlan): WalkingDay[] {
  return plan.days.filter((day): day is WalkingDay => day.kind === "walk");
}

/** A day's stretch of the route in walking order, as track segments with heights from the profile. */
function daySegments(day: WalkingDay, profile: ElevationProfile, locator: RouteLocator): string[] {
  return locator.stretchBetween(day.fromKm * 1000, day.toKm * 1000).map(({ points, alongM }) =>
    trackSegment(
      points,
      alongM.map((distanceM) => heightAt(profile, distanceM)),
    ),
  );
}

function nightWaypoint(night: number, stop: PlaceOnTrip): string {
  const category = PLACE_CATEGORY_LABELS[stop.place.category];
  const name = `Night ${night}: ${stop.place.name ?? category}`;
  const link = isWebLink(stop.website) ? stop.website : stop.osmUrl;
  return `<wpt lat="${stop.place.lat}" lon="${stop.place.lon}">
<name>${escapeXml(name)}</name>
<desc>${escapeXml(`${category}, ${Math.round(stop.distanceOffRouteM)} m from the route`)}</desc>
<link href="${escapeXml(link)}"><text>${escapeXml(stop.place.name ?? category)}</text></link>
<sym>${stop.place.category === "campsite" ? "Campground" : "Lodging"}</sym>
<type>${escapeXml(stop.place.category)}</type>
</wpt>`;
}

function dayName(day: WalkingDay): string {
  return `Day ${day.dayNumber}: ${day.fromKm.toFixed(1)} km to ${day.toKm.toFixed(1)} km`;
}

/**
 * A planned trip as GPX 1.1, with the data licence notices: a waypoint for each night, and the route walked in
 * order (reversed for a trip the other way), with heights, as one track or a track per day.
 */
export function tripGpx({ title, pageUrl, plan, profile, locator, form, generatedAt }: TripGpxInput): string {
  const days = walkingDaysOf(plan);
  const waypoints = days.flatMap((day) => (day.overnight ? [nightWaypoint(day.walkingDayNumber, day.overnight)] : []));
  const tracks =
    form === "one-track"
      ? [
          track(
            title,
            pageUrl,
            days.flatMap((day) => daySegments(day, profile, locator)),
          ),
        ]
      : days.map((day) => track(dayName(day), pageUrl, daySegments(day, profile, locator)));
  return gpxDocument(title, generatedAt, [...waypoints, ...tracks].join("\n"));
}
