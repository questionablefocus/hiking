import { PLACE_CATEGORY_LABELS } from "./place-data";
import type { Position } from "./route-data";
import { escapeXml, gpxDocument, track, trackSegment } from "./route-gpx";
import { heightAt, type RouteLocator } from "./route-measure";
import type { DayStats, StarredByNight, StarredPlace } from "./trip-plan";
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

type WalkingDayStats = Extract<DayStats, { kind: "walk" }>;

export interface PlannedTripGpxInput {
  title: string;
  pageUrl: string;
  days: DayStats[];
  starred: StarredByNight;
  profile: ElevationProfile;
  locator: RouteLocator;
  form: TripGpxForm;
  generatedAt: Date;
}

function walkingDayStatsOf(days: DayStats[]): WalkingDayStats[] {
  return days.filter((day): day is WalkingDayStats => day.kind === "walk");
}

function stretchSegments(day: WalkingDayStats, profile: ElevationProfile, locator: RouteLocator): string[] {
  return locator.stretchBetween(day.fromKm * 1000, day.toKm * 1000).map(({ points, alongM }) =>
    trackSegment(
      points,
      alongM.map((distanceM) => heightAt(profile, distanceM)),
    ),
  );
}

function waypoint(position: Position, name: string, description: string, link: string | null, symbol: string): string {
  return `<wpt lat="${position[1]}" lon="${position[0]}">
<name>${escapeXml(name)}</name>
<desc>${escapeXml(description)}</desc>
${link ? `<link href="${escapeXml(link)}"><text>${escapeXml(name)}</text></link>\n` : ""}<sym>${symbol}</sym>
</wpt>`;
}

function starredWaypoint(label: string, place: StarredPlace): string {
  const category = PLACE_CATEGORY_LABELS[place.category];
  const details = [category, `${Math.round(place.distanceOffRouteM)} m from the route`, place.phone].filter(Boolean);
  return waypoint(
    [place.lon, place.lat],
    `${label}: ${place.name ?? category}`,
    details.join(", "),
    isWebLink(place.website) ? place.website : place.osmUrl,
    place.category === "campsite" ? "Campground" : "Lodging",
  );
}

/**
 * A v2 plan (PLAN A4.2) as GPX 1.1 with the licence notices: a waypoint at each night's stop and for each starred
 * place, and the route walked in order with heights, as one track or a track per day.
 */
export function plannedTripGpx(input: PlannedTripGpxInput): string {
  const { title, pageUrl, days, starred, profile, locator, form, generatedAt } = input;
  const walkingDays = walkingDayStatsOf(days);
  const nightStops = walkingDays
    .filter((day) => !day.isLastDay)
    .map((day) =>
      waypoint(
        locator.positionAt(day.toKm * 1000),
        `Night ${day.walkingDayNumber}`,
        `End of day ${day.dayNumber}, ${day.toKm.toFixed(1)} km along the route`,
        null,
        "Flag, Blue",
      ),
    );
  const starredPlaces = [
    ...[...starred.byNight].flatMap(([night, places]) =>
      places.map((place) => starredWaypoint(`Night ${night} option`, place)),
    ),
    ...starred.other.map((place) => starredWaypoint("Starred", place)),
  ];
  const segmentsOf = (day: WalkingDayStats) => stretchSegments(day, profile, locator);
  const tracks =
    form === "one-track"
      ? [track(title, pageUrl, walkingDays.flatMap(segmentsOf))]
      : walkingDays.map((day) =>
          track(
            `Day ${day.dayNumber}: ${day.fromKm.toFixed(1)} km to ${day.toKm.toFixed(1)} km`,
            pageUrl,
            segmentsOf(day),
          ),
        );
  return gpxDocument(title, generatedAt, [...nightStops, ...starredPlaces, ...tracks].join("\n"));
}
