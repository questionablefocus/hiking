import { PLACE_CATEGORY_LABELS, type PlaceCategory, placeName } from "./place-data";
import type { Position } from "./route-data";
import { escapeXml, gpxDocument, track, trackSegment } from "./route-gpx";
import { heightAt, type RouteLocator } from "./route-measure";
import type { DayStats, StarredByNight, StarredPlace, WalkingDayStats } from "./trip-plan";
import type { ElevationProfile } from "./walking-time";
import { isWebLink } from "./web-links";

/** One track for the whole trip, or one track per walking day. Both mark each night and starred place with a waypoint. */
export type TripGpxForm = "one-track" | "track-per-day";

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

/** Garmin/GPX waypoint symbol names for each place category. */
const GPX_SYMBOL_FOR_CATEGORY: Record<PlaceCategory, string> = {
  campsite: "Campground",
  bothy: "Shelter",
  hut: "Shelter",
  shelter: "Shelter",
  hostel: "Lodging",
  guesthouse: "Lodging",
  hotel: "Lodging",
  water: "Drinking Water",
  shop: "Shopping Center",
  pub: "Bar",
  cafe: "Restaurant",
  station: "Ground Transportation",
  post_office: "Post Office",
};

function waypoint(position: Position, name: string, description: string, link: string | null, symbol: string): string {
  return `<wpt lat="${position[1]}" lon="${position[0]}">
<name>${escapeXml(name)}</name>
<desc>${escapeXml(description)}</desc>
${link ? `<link href="${escapeXml(link)}"><text>${escapeXml(name)}</text></link>\n` : ""}<sym>${escapeXml(symbol)}</sym>
</wpt>`;
}

function starredWaypoint(label: string, place: StarredPlace): string {
  const category = PLACE_CATEGORY_LABELS[place.category];
  const details = [category, `${Math.round(place.distanceOffRouteM)} m from the route`, place.phone].filter(Boolean);
  return waypoint(
    [place.lon, place.lat],
    `${label}: ${placeName(place, "km")}`,
    details.join(", "),
    isWebLink(place.website) ? place.website.trim() : place.osmUrl,
    GPX_SYMBOL_FOR_CATEGORY[place.category],
  );
}

/**
 * A planned trip (PLAN A4.2) as GPX 1.1 with the licence notices: a waypoint at each night's stop and for each starred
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
