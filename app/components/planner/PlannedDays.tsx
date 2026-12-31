import { useRef } from "react";

import { DISTANCE_UNITS, type DistanceUnits, useDistanceUnits } from "~/lib/distance-units";
import { countOf, formatDistance, formatHeight, formatWalkingTime } from "~/lib/format";
import { placeName } from "~/lib/place-data";
import {
  longestDayKm,
  type RestDayStats,
  restNightsOf,
  type StarredPlace,
  type WalkingDayStats,
} from "~/lib/trip-plan";
import { formatTripSummary } from "~/lib/trip-summary";
import { useInView } from "~/lib/use-in-view";
import type { TripPlanState } from "~/lib/use-trip-plan";
import type { ElevationProfile } from "~/lib/walking-time";

import { LINK_BUTTON_CLASS_NAME } from "../button-styles";
import { useOpenForPrinting } from "../Fold";
import { DistanceField } from "../NumberField";
import { PlaceLink, PlaceSummary } from "../PlaceDetails";
import { DayEndSlider, MiniProfile, RestDayHeading, SHORTEST_DAY_M } from "./DayProfile";

/** Starring places, shared by every place row. */
interface Stars {
  isStarred: (placeId: string) => boolean;
  toggleStar: (place: StarredPlace) => void;
}

/** A star to keep a place with the plan, or let it go. At least 44 px square for thumbs. */
function StarButton({ place, stars, units }: { place: StarredPlace; stars: Stars; units: DistanceUnits }) {
  const isStarred = stars.isStarred(place.id);
  return (
    <button
      type="button"
      aria-pressed={isStarred}
      aria-label={`Star ${placeName(place, units)}`}
      onClick={() => stars.toggleStar(place)}
      className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg border border-stone-300 text-xl text-stone-500 hover:bg-stone-100 focus-visible:outline-2 focus-visible:outline-accent-600 aria-pressed:border-amber-500 aria-pressed:bg-amber-50 aria-pressed:text-amber-600 print:hidden"
    >
      <span aria-hidden="true">{isStarred ? "★" : "☆"}</span>
    </button>
  );
}

function PlaceRow({ place, stars, units }: { place: StarredPlace; stars: Stars; units: DistanceUnits }) {
  return (
    <li className="flex items-start justify-between gap-2 py-1 text-sm">
      <span className="min-w-0">
        <PlaceSummary place={place} units={units} />
        <PlaceLink website={place.website} osmUrl={place.osmUrl} />
      </span>
      <StarButton place={place} stars={stars} units={units} />
    </li>
  );
}

/** The places starred for a night first, then the rest found near its stop, each once. */
function placesForNight(starred: StarredPlace[], nearby: StarredPlace[]): StarredPlace[] {
  const starredIds = new Set(starred.map((place) => place.id));
  return [...starred, ...nearby.filter((place) => !starredIds.has(place.id))];
}

function NightPlacesHint({
  plan,
  hasStarred,
  isLookedUp,
}: {
  plan: TripPlanState;
  hasStarred: boolean;
  /** Whether every kind switched on has been looked up for this night. */
  isLookedUp: boolean;
}) {
  const hintClassName = "text-sm text-stone-600 print:hidden";
  if (plan.shownCategories.size === 0) {
    return hasStarred ? null : <p className={hintClassName}>Switch on kinds of place to see what's near this stop.</p>;
  }
  if (isLookedUp) return <p className={hintClassName}>Nothing of those kinds near this stop.</p>;
  if (plan.hasFailedPlaces) return <p className={hintClassName}>Couldn't load some places. Try again later.</p>;
  return <p className={hintClassName}>Looking for places…</p>;
}

function NightStop({
  day,
  plan,
  hasRestAfter,
  units,
}: {
  day: WalkingDayStats;
  plan: TripPlanState;
  hasRestAfter: boolean;
  units: DistanceUnits;
}) {
  const night = day.walkingDayNumber;
  const starred = plan.starredGroups.byNight.get(night) ?? [];
  const nearby = plan.placesNearNight.get(night);
  const places = placesForNight(starred, nearby ?? []);
  const stopRef = useRef<HTMLDivElement>(null);
  useInView(stopRef, (isInView) => plan.setNightInView(night, isInView));
  return (
    <div ref={stopRef} className="space-y-2 rounded-md bg-stone-50 p-2">
      <p className="font-semibold text-stone-900">{`Night ${night}`}</p>
      <p className="text-sm text-stone-700">{`Near ${formatDistance(day.toKm * 1000, units)} along the route`}</p>
      {places.length > 0 ? (
        <ul aria-label={`Places near night ${night}`} className="divide-y divide-stone-200">
          {places.map((place) => (
            <PlaceRow key={place.id} place={place} stars={plan} units={units} />
          ))}
        </ul>
      ) : (
        <NightPlacesHint plan={plan} hasStarred={starred.length > 0} isLookedUp={nearby !== undefined} />
      )}
      <label className="flex min-h-11 items-center gap-2 text-sm text-stone-800 print:hidden">
        <input
          type="checkbox"
          checked={hasRestAfter}
          onChange={() => plan.toggleRestAfterNight(night)}
          className="h-5 w-5 accent-accent-700"
        />
        Rest day after this night
      </label>
    </div>
  );
}

/**
 * Two ways to set how far a day goes, both re-splitting the days after it. Dragging along the day reaches as far as
 * the next day's end, less the shortest day. Typing a distance, in the units chosen, reaches as far as the end of the
 * stretch, less the shortest day for each day after it; it changes the plan on Enter or leaving the field. Both move
 * in DAY_DISTANCE_STEP_KM steps.
 */
function DayEndControls({
  day,
  longestDragM,
  plan,
  units,
}: {
  day: WalkingDayStats;
  longestDragM: number;
  plan: TripPlanState;
  units: DistanceUnits;
}) {
  const setDistance = (distanceM: number) => plan.setDayDistance(day.walkingDayNumber, distanceM / 1000);
  const longestTypedM = longestDayKm(plan.inputs, plan.inputs.days, day.walkingDayNumber) * 1000;
  return (
    <div className="flex items-start gap-3 print:hidden">
      <div className="min-w-0 flex-1">
        <DayEndSlider day={day} longestDistanceM={longestDragM} units={units} onMove={setDistance} />
      </div>
      <DistanceField
        label={`${DISTANCE_UNITS[units].abbreviation} today`}
        valueM={day.distanceM}
        minM={SHORTEST_DAY_M}
        maxM={longestTypedM}
        units={units}
        onCommit={setDistance}
        className="w-24 shrink-0"
      />
    </div>
  );
}

/** What a closed day says: its climb and time, and where its night is, with the places starred and found for it. */
function dayRowFacts(day: WalkingDayStats, plan: TripPlanState, units: DistanceUnits): string {
  const facts = [`↑ ${formatHeight(day.ascentM, units)}`, `about ${formatWalkingTime(day.walkingSeconds)}`];
  if (day.isLastDay) return [...facts, "You've arrived"].join(" · ");
  const night = day.walkingDayNumber;
  const starredCount = plan.starredGroups.byNight.get(night)?.length ?? 0;
  // Places found, once its night has been looked up for every kind switched on (with none on, there's nothing to say).
  const found = plan.shownCategories.size > 0 ? plan.placesNearNight.get(night) : undefined;
  return [
    ...facts,
    `Night ${night}`,
    ...(starredCount > 0 ? [`★ ${starredCount} starred`] : []),
    ...(found ? [found.length === 0 ? "no places" : countOf(found.length, "place")] : []),
  ].join(" · ");
}

/**
 * A walking day as a short row ("Day 1 · 23.4 km", its climb and time, its night) that opens to the day's profile,
 * moving its end, the night's places and a rest day. Its night's places are looked up only once it's open, since a
 * closed day's night is never in view. Open on paper.
 */
function WalkingDayCard({
  day,
  nextDay,
  hasRestAfter,
  profile,
  plan,
  units,
}: {
  day: WalkingDayStats;
  /** The walking day after this one, if there is one: this day's end can move as far as its end. */
  nextDay: WalkingDayStats | undefined;
  hasRestAfter: boolean;
  profile: ElevationProfile;
  plan: TripPlanState;
  units: DistanceUnits;
}) {
  const foldRef = useOpenForPrinting();
  return (
    <li className="break-inside-avoid border-t border-stone-200" aria-label={`Day ${day.dayNumber}`}>
      <details ref={foldRef} className="group">
        {/* A grid rather than a wrapper, as a summary holds only text and headings. */}
        <summary className="grid min-h-14 cursor-pointer list-none grid-cols-[1fr_auto] content-center items-center gap-x-3 py-2 focus-visible:outline-2 focus-visible:outline-accent-600 [&::-webkit-details-marker]:hidden">
          <h4 className="font-bold text-stone-900">{`Day ${day.dayNumber} · ${formatDistance(day.distanceM, units)}`}</h4>
          <span
            aria-hidden="true"
            className="row-span-2 text-stone-600 transition-transform group-open:rotate-90 print:hidden"
          >
            ›
          </span>
          <span className="text-sm text-stone-700">{dayRowFacts(day, plan, units)}</span>
        </summary>
        <div className="space-y-2 pb-3">
          <p className="text-sm text-stone-700">
            {`${formatDistance(day.fromKm * 1000, units)} to ${formatDistance(day.toKm * 1000, units)} along the route · ↓ ${formatHeight(day.descentM, units)}`}
          </p>
          <MiniProfile profile={profile} day={day} />
          {nextDay && (
            <DayEndControls
              day={day}
              longestDragM={day.distanceM + nextDay.distanceM - SHORTEST_DAY_M}
              plan={plan}
              units={units}
            />
          )}
          {!day.isLastDay && (
            <NightStop key={day.walkingDayNumber} day={day} plan={plan} hasRestAfter={hasRestAfter} units={units} />
          )}
        </div>
      </details>
    </li>
  );
}

function RestDayCard({ day, onRemove }: { day: RestDayStats; onRemove: () => void }) {
  return (
    <li className="space-y-1 border-t border-stone-200 py-3" aria-label={`Day ${day.dayNumber}`}>
      <RestDayHeading dayNumber={day.dayNumber} afterNight={day.afterNight} />
      <button type="button" onClick={onRemove} className={`${LINK_BUTTON_CLASS_NAME} print:hidden`}>
        Remove this rest day
      </button>
    </li>
  );
}

/** Starred places no night's stop is near any more, so changing the days never loses one. */
function OtherStarredPlaces({ places, stars, units }: { places: StarredPlace[]; stars: Stars; units: DistanceUnits }) {
  if (places.length === 0) return null;
  return (
    <section aria-label="Other starred places" className="space-y-1 border-t border-stone-200 py-3">
      <h4 className="font-bold text-stone-900">Other starred places</h4>
      <p className="text-sm text-stone-700">Not near any night's stop now. Unstar them if you don't need them.</p>
      <ul className="divide-y divide-stone-200">
        {places.map((place) => (
          <PlaceRow key={place.id} place={place} stars={stars} units={units} />
        ))}
      </ul>
    </section>
  );
}

/** The trip day by day: where each day goes and how hard it is, and the places near each night's stop. */
export function PlannedDays({ plan, profile }: { plan: TripPlanState; profile: ElevationProfile }) {
  const [units] = useDistanceUnits();
  const { days } = plan;
  const walkingDays = days.filter((day): day is WalkingDayStats => day.kind === "walk");
  const restNights = new Set(restNightsOf(plan.inputs.days));

  return (
    <section aria-label="Itinerary" className="space-y-2">
      <h3 className="font-semibold text-stone-900">Itinerary</h3>
      <p className="text-sm text-stone-700">{formatTripSummary(days, units)}</p>
      <ol>
        {days.map((day) =>
          day.kind === "walk" ? (
            <WalkingDayCard
              // Keyed by walking day, so a day stays open when a rest day is added or taken away before it.
              key={`walk ${day.walkingDayNumber}`}
              day={day}
              nextDay={walkingDays[day.walkingDayNumber]}
              hasRestAfter={restNights.has(day.walkingDayNumber)}
              profile={profile}
              plan={plan}
              units={units}
            />
          ) : (
            <RestDayCard
              key={`rest ${day.afterNight}`}
              day={day}
              onRemove={() => plan.toggleRestAfterNight(day.afterNight)}
            />
          ),
        )}
      </ol>
      <OtherStarredPlaces places={plan.starredGroups.other} stars={plan} units={units} />
    </section>
  );
}
