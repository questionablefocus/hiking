import { type DistanceUnits, useDistanceUnits } from "~/lib/distance-units";
import { formatDistance, formatHeight, formatShortDistance, formatWalkingTime } from "~/lib/format";
import { PLACE_CATEGORY_COLOURS, PLACE_CATEGORY_LABELS, type PlaceAlongRoute } from "~/lib/place-data";
import type { DayStats, StarredPlace } from "~/lib/trip-plan";
import type { TripPlanState } from "~/lib/use-trip-plan";
import type { ElevationProfile } from "~/lib/walking-time";
import { isWebLink } from "~/lib/web-links";

import { CategoryDot } from "../PlaceKindChips";
import { DayEndSlider, MiniProfile } from "./DayProfile";

type WalkingDayStats = Extract<DayStats, { kind: "walk" }>;
type RestDayStats = Extract<DayStats, { kind: "rest" }>;
type ShownPlace = PlaceAlongRoute | StarredPlace;

function placeName(place: ShownPlace): string {
  return place.name ?? PLACE_CATEGORY_LABELS[place.category];
}

function PlaceLink({ place }: { place: ShownPlace }) {
  const hasWebsite = isWebLink(place.website);
  return (
    <a
      href={hasWebsite ? place.website! : place.osmUrl}
      target="_blank"
      rel="noreferrer"
      className="text-sm font-medium text-accent-700 underline underline-offset-2 hover:text-accent-800"
    >
      {hasWebsite ? "Website" : "View on OpenStreetMap"}
    </a>
  );
}

/** A star to keep a place with the plan, or let it go. At least 44 px square for thumbs. */
function StarButton({ place, plan }: { place: ShownPlace; plan: TripPlanState }) {
  const isStarred = plan.isStarred(place.id);
  return (
    <button
      type="button"
      aria-pressed={isStarred}
      aria-label={`Star ${placeName(place)}`}
      onClick={() => plan.toggleStar(place)}
      className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg border border-stone-300 text-xl text-stone-500 hover:bg-stone-100 focus-visible:outline-2 focus-visible:outline-accent-600 aria-pressed:border-amber-500 aria-pressed:bg-amber-50 aria-pressed:text-amber-600 print:hidden"
    >
      <span aria-hidden="true">{isStarred ? "★" : "☆"}</span>
    </button>
  );
}

function PlaceRow({ place, plan, units }: { place: ShownPlace; plan: TripPlanState; units: DistanceUnits }) {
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
        <PlaceLink place={place} />
      </span>
      <StarButton place={place} plan={plan} />
    </li>
  );
}

/** The places starred for a night first, then the rest found near its stop, each once. */
function placesForNight(starred: StarredPlace[], nearby: PlaceAlongRoute[]): ShownPlace[] {
  const starredIds = new Set(starred.map((place) => place.id));
  return [...starred, ...nearby.filter((place) => !starredIds.has(place.id))];
}

function NightPlacesHint({ plan, hasStarred }: { plan: TripPlanState; hasStarred: boolean }) {
  if (plan.shownCategories.size === 0) {
    return hasStarred ? null : (
      <p className="text-sm text-stone-600 print:hidden">Switch on kinds of place to see what's near this stop.</p>
    );
  }
  if (plan.isLoadingPlaces) return <p className="text-sm text-stone-600 print:hidden">Looking for places…</p>;
  return <p className="text-sm text-stone-600 print:hidden">Nothing of those kinds near this stop.</p>;
}

function hasRestDayAfter(plan: TripPlanState, night: number): boolean {
  return plan.days?.some((day) => day.kind === "rest" && day.afterNight === night) ?? false;
}

function NightStop({ day, plan, units }: { day: WalkingDayStats; plan: TripPlanState; units: DistanceUnits }) {
  const night = day.walkingDayNumber;
  const starred = plan.starredGroups.byNight.get(night) ?? [];
  const places = placesForNight(starred, plan.placesNearNight.get(night) ?? []);
  const hasRestAfter = hasRestDayAfter(plan, night);
  return (
    <div className="space-y-2 rounded-md bg-stone-50 p-2">
      <p className="font-semibold text-stone-900">{`Night ${night}`}</p>
      <p className="text-sm text-stone-700">{`Near ${formatDistance(day.toKm * 1000, units)} along the route`}</p>
      {places.length > 0 ? (
        <ul aria-label={`Places near night ${night}`} className="divide-y divide-stone-200">
          {places.map((place) => (
            <PlaceRow key={place.id} place={place} plan={plan} units={units} />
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
  profile,
  plan,
  units,
}: {
  day: WalkingDayStats;
  /** The walking day after this one, if there is one: this day's end can move as far as its end. */
  nextDay: WalkingDayStats | undefined;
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
            longestDistanceM={day.distanceM + nextDay.distanceM - 1000}
            units={units}
            onMove={(km) => plan.setDayEnd(day.walkingDayNumber, km)}
          />
        </div>
      )}
      {day.isLastDay ? (
        <p className="text-sm font-semibold text-stone-900">You've arrived.</p>
      ) : (
        <NightStop day={day} plan={plan} units={units} />
      )}
    </li>
  );
}

function RestDayCard({ day, plan }: { day: RestDayStats; plan: TripPlanState }) {
  return (
    <li className="space-y-1 border-t border-stone-200 py-3" aria-label={`Day ${day.dayNumber}`}>
      <h4 className="font-bold text-stone-900">{`Day ${day.dayNumber}: rest day`}</h4>
      <p className="text-sm text-stone-700">{`Another night where night ${day.afterNight} was spent.`}</p>
      <button
        type="button"
        onClick={() => plan.toggleRestAfterNight(day.afterNight)}
        className="min-h-11 text-sm font-semibold text-accent-700 underline underline-offset-2 print:hidden"
      >
        Remove this rest day
      </button>
    </li>
  );
}

/** Starred places no night's stop is near any more, so changing the days never loses one. */
function OtherStarredPlaces({ plan, units }: { plan: TripPlanState; units: DistanceUnits }) {
  const { other } = plan.starredGroups;
  if (other.length === 0) return null;
  return (
    <section aria-label="Other starred places" className="space-y-1 border-t border-stone-200 py-3">
      <h4 className="font-bold text-stone-900">Other starred places</h4>
      <p className="text-sm text-stone-700">Not near any night's stop now. Unstar them if you don't need them.</p>
      <ul className="divide-y divide-stone-200">
        {other.map((place) => (
          <PlaceRow key={place.id} place={place} plan={plan} units={units} />
        ))}
      </ul>
    </section>
  );
}

/** The trip day by day: where each day goes and how hard it is, and the places near each night's stop. */
export function PlannedDays({ plan, profile }: { plan: TripPlanState; profile: ElevationProfile }) {
  const [units] = useDistanceUnits();
  const days = plan.days ?? [];
  const walkingDays = days.filter((day): day is WalkingDayStats => day.kind === "walk");
  const restDays = days.length - walkingDays.length;
  const distanceM = walkingDays.reduce((total, day) => total + day.distanceM, 0);
  const walkingSeconds = walkingDays.reduce((total, day) => total + day.walkingSeconds, 0);
  const summary = [
    `${days.length} days`,
    restDays > 0 ? `including ${restDays} rest ${restDays === 1 ? "day" : "days"}` : null,
    formatDistance(distanceM, units),
    `about ${formatWalkingTime(walkingSeconds)} walking`,
  ].filter(Boolean);

  return (
    <section aria-label="Itinerary" className="space-y-2">
      <h3 className="font-semibold text-stone-900">Itinerary</h3>
      <p className="text-sm text-stone-700">{summary.join(" · ")}</p>
      <ol>
        {days.map((day) =>
          day.kind === "walk" ? (
            <WalkingDayCard
              key={day.dayNumber}
              day={day}
              nextDay={walkingDays[walkingDays.indexOf(day) + 1]}
              profile={profile}
              plan={plan}
              units={units}
            />
          ) : (
            <RestDayCard key={day.dayNumber} day={day} plan={plan} />
          ),
        )}
      </ol>
      <OtherStarredPlaces plan={plan} units={units} />
    </section>
  );
}
