import { useState } from "react";

import { type DistanceUnits, useDistanceUnits } from "~/lib/distance-units";
import { formatDistance, formatHeight, formatShortDistance, formatWalkingTime } from "~/lib/format";
import { PLACE_CATEGORY_COLOURS, PLACE_CATEGORY_LABELS } from "~/lib/place-data";
import type { PlaceOnTrip, RestDay, StopsOnTheWay, TripPlan, WalkingDay } from "~/lib/trip-planner";
import type { ElevationProfile } from "~/lib/walking-time";
import { isWebLink } from "~/lib/web-links";

/** What the itinerary can change about a day. Absent on a saved plan's read-only itinerary. */
export interface ItineraryActions {
  stayAt: (walkingDayNumber: number, placeId: string) => void;
  /** Ends a day around a point on the route (route km), choosing the best place near it. */
  endDayNear: (walkingDayNumber: number, km: number) => void;
  toggleRestAfterNight: (night: number) => void;
  restAfterNights: number[];
}

const STOP_KIND_LABELS: Record<keyof StopsOnTheWay, string> = {
  water: "Water",
  resupply: "Shops",
  food: "Pubs and cafés",
  transport: "Stations",
};

function placeName(stop: PlaceOnTrip): string {
  return stop.place.name ?? PLACE_CATEGORY_LABELS[stop.place.category];
}

function PlaceLink({ stop }: { stop: PlaceOnTrip }) {
  const hasWebsite = isWebLink(stop.website);
  return (
    <a
      href={hasWebsite ? stop.website! : stop.osmUrl}
      target="_blank"
      rel="noreferrer"
      className="text-sm font-medium text-accent-700 underline underline-offset-2 hover:text-accent-800"
    >
      {hasWebsite ? "Website" : "View on OpenStreetMap"}
    </a>
  );
}

/** A day's heights as a small filled line, in walking order. Decoration: the numbers are in the day's stats. */
function MiniProfile({ profile, day }: { profile: ElevationProfile; day: WalkingDay }) {
  const lowKm = Math.min(day.fromKm, day.toKm);
  const highKm = Math.max(day.fromKm, day.toKm);
  const samples = profile.distances_m.flatMap((distanceM, index) =>
    distanceM >= lowKm * 1000 && distanceM <= highKm * 1000
      ? [{ distanceM, heightM: profile.elevations_m[index] }]
      : [],
  );
  if (samples.length < 2) return null;
  const heights = samples.map((sample) => sample.heightM);
  const lowest = Math.min(...heights);
  const range = Math.max(50, Math.max(...heights) - lowest);
  const reverse = day.fromKm > day.toKm;
  const step = Math.max(1, Math.floor(samples.length / 200));
  const points = samples
    .filter((_, index) => index % step === 0)
    .map(({ distanceM, heightM }) => {
      const share = (distanceM / 1000 - lowKm) / (highKm - lowKm);
      return `${((reverse ? 1 - share : share) * 100).toFixed(2)},${(40 - ((heightM - lowest) / range) * 36).toFixed(2)}`;
    })
    .toSorted((a, b) => Number(a.split(",")[0]) - Number(b.split(",")[0]));
  return (
    <svg aria-hidden="true" viewBox="0 0 100 40" preserveAspectRatio="none" className="h-10 w-full">
      <path d={`M0,40L${points.join("L")}L100,40Z`} className="fill-accent-600/15" />
      <path
        d={`M${points.join("L")}`}
        className="fill-none stroke-accent-700"
        strokeWidth={1}
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

/**
 * Drag (or use the arrow keys) to end the day sooner or later, up to where the next day ends. The planner then
 * picks the best place near the new point and re-plans the days after it.
 */
function DayEndSlider({
  day,
  longestDistanceM,
  units,
  onMove,
}: {
  day: WalkingDay;
  longestDistanceM: number;
  units: DistanceUnits;
  onMove: (km: number) => void;
}) {
  const [draggedDistanceM, setDraggedDistanceM] = useState<number | null>(null);
  const shownDistanceM = draggedDistanceM ?? day.distanceM;
  const direction = day.toKm >= day.fromKm ? 1 : -1;
  const commit = () => {
    if (draggedDistanceM === null) return;
    onMove(day.fromKm + (direction * draggedDistanceM) / 1000);
    setDraggedDistanceM(null);
  };
  return (
    <label className="block">
      <span className="text-sm text-stone-800">{`Move this day's end: ${formatDistance(shownDistanceM, units)} today`}</span>
      <input
        type="range"
        min={1000}
        max={Math.round(longestDistanceM)}
        step={100}
        value={Math.round(shownDistanceM)}
        onChange={(event) => setDraggedDistanceM(Number(event.target.value))}
        onPointerUp={commit}
        onKeyUp={commit}
        onBlur={commit}
        className="h-11 w-full accent-accent-700"
      />
    </label>
  );
}

function OvernightStop({ day, units, actions }: { day: WalkingDay; units: DistanceUnits; actions?: ItineraryActions }) {
  if (day.isLastDay) return <p className="text-sm font-semibold text-stone-900">You've arrived.</p>;
  const night = day.walkingDayNumber;
  return (
    <div className="space-y-2">
      {day.overnight ? (
        <div>
          <p className="text-sm text-stone-700">Night {night}</p>
          <p className="flex items-center gap-2 font-semibold text-stone-900">
            <span
              aria-hidden="true"
              className="h-3 w-3 shrink-0 rounded-full"
              style={{ background: PLACE_CATEGORY_COLOURS[day.overnight.place.category] }}
            />
            {placeName(day.overnight)}
          </p>
          <p className="text-sm text-stone-700">
            {`${PLACE_CATEGORY_LABELS[day.overnight.place.category]} · ${formatShortDistance(day.overnight.distanceOffRouteM, units)} off the route`}
          </p>
          <PlaceLink stop={day.overnight} />
        </div>
      ) : (
        <p className="rounded-md bg-amber-50 p-2 text-sm text-amber-900">
          No accommodation found nearby. The day ends at its target; you'll need to find somewhere to stay.
        </p>
      )}
      {day.indoorNightNotMet && (
        <p className="text-sm text-amber-900">
          This was meant to be a night indoors, but there's nowhere indoors nearby.
        </p>
      )}
      {actions && day.alternatives.length > 0 && (
        <details>
          <summary className="min-h-11 cursor-pointer content-center text-sm font-semibold text-accent-700">
            {`Other places nearby (${day.alternatives.length})`}
          </summary>
          <ul className="space-y-2 pt-1">
            {day.alternatives.map((stop) => (
              <li key={stop.place.id} className="flex items-start justify-between gap-2 text-sm">
                <span>
                  <span className="block font-semibold text-stone-900">{placeName(stop)}</span>
                  <span className="block text-stone-700">
                    {`${PLACE_CATEGORY_LABELS[stop.place.category]} · ${formatDistance(stop.km * 1000, units)} along · ${formatShortDistance(stop.distanceOffRouteM, units)} off`}
                  </span>
                  <PlaceLink stop={stop} />
                </span>
                <button
                  type="button"
                  onClick={() => actions.stayAt(day.walkingDayNumber, stop.place.id)}
                  className="min-h-11 shrink-0 rounded-lg border border-stone-300 px-3 font-semibold text-stone-800 hover:bg-stone-100"
                >
                  Stay here
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
      {actions && (
        <label className="flex min-h-11 items-center gap-2 text-sm text-stone-800">
          <input
            type="checkbox"
            checked={actions.restAfterNights.includes(night)}
            onChange={() => actions.toggleRestAfterNight(night)}
            className="h-5 w-5 accent-accent-700"
          />
          Rest day after this night
        </label>
      )}
    </div>
  );
}

function StopsOnTheWayList({ stops }: { stops: StopsOnTheWay }) {
  const kinds = (Object.keys(STOP_KIND_LABELS) as (keyof StopsOnTheWay)[]).filter((kind) => stops[kind].length > 0);
  if (kinds.length === 0) return <p className="text-sm text-stone-700">No water, shops or pubs recorded on the way.</p>;
  return (
    <details>
      <summary className="min-h-11 cursor-pointer content-center text-sm font-semibold text-accent-700">
        {`On the way: ${kinds.map((kind) => `${stops[kind].length} ${STOP_KIND_LABELS[kind].toLowerCase()}`).join(", ")}`}
      </summary>
      <div className="space-y-2 pt-1 text-sm">
        {kinds.map((kind) => (
          <div key={kind}>
            <p className="font-semibold text-stone-900">{STOP_KIND_LABELS[kind]}</p>
            <ul className="text-stone-700">
              {stops[kind].map((stop) => (
                <li key={stop.place.id}>{`${placeName(stop)} (${PLACE_CATEGORY_LABELS[stop.place.category]})`}</li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </details>
  );
}

function WalkingDayCard({
  day,
  nextDay,
  profile,
  units,
  actions,
}: {
  day: WalkingDay;
  /** The walking day after this one, if there is one: this day's end can move as far as its end. */
  nextDay: WalkingDay | undefined;
  profile: ElevationProfile | null;
  units: DistanceUnits;
  actions?: ItineraryActions;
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
      {profile && <MiniProfile profile={profile} day={day} />}
      {actions && nextDay && (
        <DayEndSlider
          key={day.toKm}
          day={day}
          longestDistanceM={day.distanceM + nextDay.distanceM - 1000}
          units={units}
          onMove={(km) => actions.endDayNear(day.walkingDayNumber, km)}
        />
      )}
      <StopsOnTheWayList stops={day.stops} />
      <OvernightStop day={day} units={units} actions={actions} />
    </li>
  );
}

function RestDayCard({ day, actions }: { day: RestDay; actions?: ItineraryActions }) {
  return (
    <li className="space-y-1 border-t border-stone-200 py-3" aria-label={`Day ${day.dayNumber}`}>
      <h4 className="font-bold text-stone-900">{`Day ${day.dayNumber}: rest day`}</h4>
      {day.overnight && <p className="text-sm text-stone-700">{`Another night at ${placeName(day.overnight)}.`}</p>}
      {actions && (
        <button
          type="button"
          onClick={() => actions.toggleRestAfterNight(day.afterNight)}
          className="min-h-11 text-sm font-semibold text-accent-700 underline underline-offset-2"
        >
          Remove this rest day
        </button>
      )}
    </li>
  );
}

/** The trip day by day: where each day goes, how hard it is, what's on the way and where you sleep. */
export function TripItinerary({
  plan,
  profile,
  actions,
}: {
  plan: TripPlan;
  profile: ElevationProfile | null;
  actions?: ItineraryActions;
}) {
  const [units] = useDistanceUnits();
  const walkingDays = plan.days.filter((day): day is WalkingDay => day.kind === "walk");
  const restDays = plan.days.length - walkingDays.length;
  const summary = [
    `${plan.days.length} days`,
    restDays > 0 ? `including ${restDays} rest ${restDays === 1 ? "day" : "days"}` : null,
    formatDistance(plan.distanceM, units),
    `about ${formatWalkingTime(plan.walkingSeconds)} walking`,
  ].filter(Boolean);

  return (
    <section aria-label="Itinerary" className="space-y-2">
      <h3 className="font-semibold text-stone-900">Itinerary</h3>
      <p className="text-sm text-stone-700">{summary.join(" · ")}</p>
      <ol className="space-y-0">
        {plan.days.map((day) =>
          day.kind === "walk" ? (
            <WalkingDayCard
              key={day.dayNumber}
              day={day}
              nextDay={walkingDays[walkingDays.indexOf(day) + 1]}
              profile={profile}
              units={units}
              actions={actions}
            />
          ) : (
            <RestDayCard key={day.dayNumber} day={day} actions={actions} />
          ),
        )}
      </ol>
    </section>
  );
}
