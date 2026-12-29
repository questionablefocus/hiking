import { type DistanceUnits, useDistanceUnits } from "~/lib/distance-units";
import { formatDistance, formatHeight, formatShortDistance, formatWalkingTime } from "~/lib/format";
import { PLACE_CATEGORY_COLOURS, PLACE_CATEGORY_LABELS } from "~/lib/place-data";
import { type DayStats, restNightsOf, type StarredPlace } from "~/lib/trip-plan";
import type { TripPlanState } from "~/lib/use-trip-plan";
import type { ElevationProfile } from "~/lib/walking-time";

import { CategoryDot } from "../PlaceKindChips";
import { PlaceLink } from "../PlaceLink";
import { DayEndSlider, MiniProfile, SHORTEST_DAY_M } from "./DayProfile";

type WalkingDayStats = Extract<DayStats, { kind: "walk" }>;
type RestDayStats = Extract<DayStats, { kind: "rest" }>;

/** Starring places, shared by every place row. */
interface Stars {
  isStarred: (placeId: string) => boolean;
  toggleStar: (place: StarredPlace) => void;
}

function placeName(place: StarredPlace): string {
  return place.name ?? PLACE_CATEGORY_LABELS[place.category];
}

/** A star to keep a place with the plan, or let it go. At least 44 px square for thumbs. */
function StarButton({ place, stars }: { place: StarredPlace; stars: Stars }) {
  const isStarred = stars.isStarred(place.id);
  return (
    <button
      type="button"
      aria-pressed={isStarred}
      aria-label={`Star ${placeName(place)}`}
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
        <span className="flex items-center gap-2 font-semibold text-stone-900">
          <CategoryDot colour={PLACE_CATEGORY_COLOURS[place.category]} />
          {placeName(place)}
        </span>
        <span className="block text-stone-700">
          {`${PLACE_CATEGORY_LABELS[place.category]} · ${formatDistance(place.kmAlongRoute * 1000, units)} along · ${formatShortDistance(place.distanceOffRouteM, units)} off the route`}
        </span>
        <PlaceLink website={place.website} osmUrl={place.osmUrl} />
      </span>
      <StarButton place={place} stars={stars} />
    </li>
  );
}

/** The places starred for a night first, then the rest found near its stop, each once. */
function placesForNight(starred: StarredPlace[], nearby: StarredPlace[]): StarredPlace[] {
  const starredIds = new Set(starred.map((place) => place.id));
  return [...starred, ...nearby.filter((place) => !starredIds.has(place.id))];
}

function NightPlacesHint({ plan, hasStarred }: { plan: TripPlanState; hasStarred: boolean }) {
  const hintClassName = "text-sm text-stone-600 print:hidden";
  if (plan.shownCategories.size === 0) {
    return hasStarred ? null : <p className={hintClassName}>Switch on kinds of place to see what's near this stop.</p>;
  }
  if (plan.isLoadingPlaces) return <p className={hintClassName}>Looking for places…</p>;
  if (plan.hasFailedPlaces) return <p className={hintClassName}>Couldn't load some places. Try again later.</p>;
  return <p className={hintClassName}>Nothing of those kinds near this stop.</p>;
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
  const places = placesForNight(starred, plan.placesNearNight.get(night) ?? []);
  return (
    <div className="space-y-2 rounded-md bg-stone-50 p-2">
      <p className="font-semibold text-stone-900">{`Night ${night}`}</p>
      <p className="text-sm text-stone-700">{`Near ${formatDistance(day.toKm * 1000, units)} along the route`}</p>
      {places.length > 0 ? (
        <ul aria-label={`Places near night ${night}`} className="divide-y divide-stone-200">
          {places.map((place) => (
            <PlaceRow key={place.id} place={place} stars={plan} units={units} />
          ))}
        </ul>
      ) : (
        <NightPlacesHint plan={plan} hasStarred={starred.length > 0} />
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
  const facts = [
    formatDistance(day.distanceM, units),
    `↑ ${formatHeight(day.ascentM, units)}`,
    `↓ ${formatHeight(day.descentM, units)}`,
    `about ${formatWalkingTime(day.walkingSeconds)}`,
  ];
  return (
    <li className="break-inside-avoid space-y-2 border-t border-stone-200 py-3" aria-label={`Day ${day.dayNumber}`}>
      <h4 className="font-bold text-stone-900">{`Day ${day.dayNumber}`}</h4>
      <p className="text-sm text-stone-700">
        {`${formatDistance(day.fromKm * 1000, units)} to ${formatDistance(day.toKm * 1000, units)} along the route`}
      </p>
      <p className="font-semibold text-stone-900">{facts.join(" · ")}</p>
      <MiniProfile profile={profile} day={day} />
      {nextDay && (
        <div className="print:hidden">
          <DayEndSlider
            key={day.toKm}
            day={day}
            longestDistanceM={day.distanceM + nextDay.distanceM - SHORTEST_DAY_M}
            units={units}
            onMove={(km) => plan.setDayEnd(day.walkingDayNumber, km)}
          />
        </div>
      )}
      {day.isLastDay ? (
        <p className="text-sm font-semibold text-stone-900">You've arrived.</p>
      ) : (
        <NightStop day={day} plan={plan} hasRestAfter={hasRestAfter} units={units} />
      )}
    </li>
  );
}

function RestDayCard({ day, onRemove }: { day: RestDayStats; onRemove: () => void }) {
  return (
    <li className="space-y-1 border-t border-stone-200 py-3" aria-label={`Day ${day.dayNumber}`}>
      <h4 className="font-bold text-stone-900">{`Day ${day.dayNumber}: rest day`}</h4>
      <p className="text-sm text-stone-700">{`Another night where night ${day.afterNight} was spent.`}</p>
      <button
        type="button"
        onClick={onRemove}
        className="min-h-11 text-sm font-semibold text-accent-700 underline underline-offset-2 print:hidden"
      >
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

function tripSummary(days: DayStats[], walkingDays: WalkingDayStats[], units: DistanceUnits): string {
  const restDays = days.length - walkingDays.length;
  const distanceM = walkingDays.reduce((total, day) => total + day.distanceM, 0);
  const walkingSeconds = walkingDays.reduce((total, day) => total + day.walkingSeconds, 0);
  return [
    `${days.length} days`,
    restDays > 0 ? `including ${restDays} rest ${restDays === 1 ? "day" : "days"}` : null,
    formatDistance(distanceM, units),
    `about ${formatWalkingTime(walkingSeconds)} walking`,
  ]
    .filter(Boolean)
    .join(" · ");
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
      <p className="text-sm text-stone-700">{tripSummary(days, walkingDays, units)}</p>
      <ol>
        {days.map((day) =>
          day.kind === "walk" ? (
            <WalkingDayCard
              key={day.dayNumber}
              day={day}
              nextDay={walkingDays[day.walkingDayNumber]}
              hasRestAfter={restNights.has(day.walkingDayNumber)}
              profile={profile}
              plan={plan}
              units={units}
            />
          ) : (
            <RestDayCard key={day.dayNumber} day={day} onRemove={() => plan.toggleRestAfterNight(day.afterNight)} />
          ),
        )}
      </ol>
      <OtherStarredPlaces places={plan.starredGroups.other} stars={plan} units={units} />
    </section>
  );
}
