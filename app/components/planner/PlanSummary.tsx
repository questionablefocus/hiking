import { type DistanceUnits, useDistanceUnits } from "~/lib/distance-units";
import { formatDistance, formatHeight, formatShortDistance, formatWalkingTime } from "~/lib/format";
import { PLACE_CATEGORY_COLOURS, PLACE_CATEGORY_LABELS } from "~/lib/place-data";
import type { DayStats, StarredByNight, StarredPlace } from "~/lib/trip-plan";
import { isWebLink } from "~/lib/web-links";

import { CategoryDot } from "../PlaceKindChips";

type WalkingDayStats = Extract<DayStats, { kind: "walk" }>;

const linkClassName = "font-medium text-accent-700 underline underline-offset-2 hover:text-accent-800";

/** Everything kept about a starred place: what it is, where, and how to get in touch. */
function StarredOption({ place, units }: { place: StarredPlace; units: DistanceUnits }) {
  return (
    <li className="space-y-0.5 py-2 text-sm">
      <p className="flex items-center gap-2 font-semibold text-stone-900">
        <CategoryDot colour={PLACE_CATEGORY_COLOURS[place.category]} />
        {place.name ?? PLACE_CATEGORY_LABELS[place.category]}
      </p>
      <p className="text-stone-700">
        {`${PLACE_CATEGORY_LABELS[place.category]} · ${formatShortDistance(place.distanceOffRouteM, units)} off the route, at ${formatDistance(place.kmAlongRoute * 1000, units)}`}
      </p>
      <p className="flex flex-wrap gap-x-4 gap-y-1">
        {isWebLink(place.website) && (
          <a href={place.website} target="_blank" rel="noreferrer" className={linkClassName}>
            Website
          </a>
        )}
        {place.phone && (
          <a href={`tel:${place.phone.replaceAll(/[^\d+]/g, "")}`} className={linkClassName}>
            {place.phone}
          </a>
        )}
        <a href={place.osmUrl} target="_blank" rel="noreferrer" className={linkClassName}>
          OpenStreetMap
        </a>
      </p>
    </li>
  );
}

function StarredOptions({ places, label, units }: { places: StarredPlace[]; label: string; units: DistanceUnits }) {
  return (
    <ul aria-label={label} className="divide-y divide-stone-200">
      {places.map((place) => (
        <StarredOption key={place.id} place={place} units={units} />
      ))}
    </ul>
  );
}

function SummaryDay({ day, starred, units }: { day: WalkingDayStats; starred: StarredPlace[]; units: DistanceUnits }) {
  const night = day.walkingDayNumber;
  const facts = [
    formatDistance(day.distanceM, units),
    `↑ ${formatHeight(day.ascentM, units)}`,
    `↓ ${formatHeight(day.descentM, units)}`,
    `about ${formatWalkingTime(day.walkingSeconds)}`,
  ];
  return (
    <li className="break-inside-avoid space-y-1 border-t border-stone-200 py-3" aria-label={`Day ${day.dayNumber}`}>
      <h4 className="font-bold text-stone-900">{`Day ${day.dayNumber}`}</h4>
      <p className="text-sm text-stone-700">
        {`${formatDistance(day.fromKm * 1000, units)} to ${formatDistance(day.toKm * 1000, units)} along the route`}
      </p>
      <p className="font-semibold text-stone-900">{facts.join(" · ")}</p>
      {day.isLastDay ? (
        <p className="text-sm font-semibold text-stone-900">You've arrived.</p>
      ) : (
        <div className="mt-2 rounded-md bg-stone-50 p-2">
          <p className="font-semibold text-stone-900">{`Night ${night}`}</p>
          {starred.length > 0 ? (
            <StarredOptions places={starred} label={`Options for night ${night}`} units={units} />
          ) : (
            <p className="text-sm text-stone-700">No places starred for this night.</p>
          )}
        </div>
      )}
    </li>
  );
}

/** A saved plan, night by night: each day's walk, then the places starred as options for the night after it. */
export function PlanSummary({ days, starred }: { days: DayStats[]; starred: StarredByNight }) {
  const [units] = useDistanceUnits();
  return (
    <section aria-label="Itinerary" className="space-y-2">
      <ol>
        {days.map((day) =>
          day.kind === "walk" ? (
            <SummaryDay
              key={day.dayNumber}
              day={day}
              starred={starred.byNight.get(day.walkingDayNumber) ?? []}
              units={units}
            />
          ) : (
            <li key={day.dayNumber} className="border-t border-stone-200 py-3" aria-label={`Day ${day.dayNumber}`}>
              <h4 className="font-bold text-stone-900">{`Day ${day.dayNumber}: rest day`}</h4>
              <p className="text-sm text-stone-700">{`Another night where night ${day.afterNight} was spent.`}</p>
            </li>
          ),
        )}
      </ol>
      {starred.other.length > 0 && (
        <section aria-label="Other starred places" className="border-t border-stone-200 py-3">
          <h4 className="font-bold text-stone-900">Other starred places</h4>
          <StarredOptions places={starred.other} label="Other starred places" units={units} />
        </section>
      )}
    </section>
  );
}
