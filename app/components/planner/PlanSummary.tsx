import { type DistanceUnits, useDistanceUnits } from "~/lib/distance-units";
import type { DayOutline, StarredByNight, StarredPlace, WalkingDayOutline } from "~/lib/trip-plan";

import { PlaceContactLinks, PlaceSummary } from "../PlaceDetails";
import { DayHeading, RestDayHeading } from "./DayProfile";

function StarredOptions({ places, label, units }: { places: StarredPlace[]; label: string; units: DistanceUnits }) {
  return (
    <ul aria-label={label} className="divide-y divide-stone-200">
      {places.map((place) => (
        <li key={place.id} className="space-y-0.5 py-2 text-sm">
          <PlaceSummary place={place} units={units} />
          <PlaceContactLinks place={place} />
        </li>
      ))}
    </ul>
  );
}

function SummaryDay({
  day,
  starred,
  units,
}: {
  day: WalkingDayOutline;
  starred: StarredPlace[];
  units: DistanceUnits;
}) {
  const night = day.walkingDayNumber;
  return (
    <li className="break-inside-avoid space-y-1 border-t border-stone-200 py-3" aria-label={`Day ${day.dayNumber}`}>
      <DayHeading day={day} units={units} headingLevel="h3" />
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
export function PlanSummary({ days, starred }: { days: DayOutline[]; starred: StarredByNight }) {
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
              <RestDayHeading dayNumber={day.dayNumber} afterNight={day.afterNight} headingLevel="h3" />
            </li>
          ),
        )}
      </ol>
      {starred.other.length > 0 && (
        <section aria-label="Other starred places" className="border-t border-stone-200 py-3">
          <h3 className="font-bold text-stone-900">Other starred places</h3>
          <StarredOptions places={starred.other} label="Other starred places" units={units} />
        </section>
      )}
    </section>
  );
}
