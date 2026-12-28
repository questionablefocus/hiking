import { useState } from "react";

import { useDistanceUnits } from "~/lib/distance-units";
import { formatDistance, formatHeight, formatWalkingTime } from "~/lib/format";
import type { RouteDetail } from "~/lib/route-data";
import { DEFAULT_WALKING_PACE, WALKING_PACES, type WalkingPace, walkingSecondsAtPace } from "~/lib/walking-time";

/** Official distances within this share of ours are treated as the same and not shown separately. */
const SAME_DISTANCE_TOLERANCE = 0.005;

function Stat({ label, value, detail }: { label: string; value: string; detail?: string }) {
  return (
    <div className="bg-white p-3">
      <dt className="text-xs font-semibold tracking-wide text-stone-600 uppercase">{label}</dt>
      <dd className="text-lg font-bold text-stone-900">{value}</dd>
      {detail && <dd className="text-xs text-stone-600">{detail}</dd>}
    </div>
  );
}

function officialDistanceDiffers(route: RouteDetail): route is RouteDetail & { distanceOfficialM: number } {
  return (
    route.distanceOfficialM !== null &&
    Math.abs(route.distanceOfficialM - route.distanceM) / route.distanceM > SAME_DISTANCE_TOLERANCE
  );
}

function PaceSetting({ pace, onChange }: { pace: WalkingPace; onChange: (pace: WalkingPace) => void }) {
  return (
    <fieldset className="mt-3">
      <legend className="text-sm font-medium text-stone-800">Walking pace</legend>
      <div className="mt-1 flex rounded-lg border border-stone-300 p-0.5">
        {(Object.keys(WALKING_PACES) as WalkingPace[]).map((option) => (
          <label
            key={option}
            className="flex min-h-11 flex-1 cursor-pointer items-center justify-center rounded-md text-sm font-semibold text-stone-700 hover:bg-stone-100 has-checked:bg-accent-700 has-checked:text-white has-focus-visible:outline-2 has-focus-visible:outline-accent-600"
          >
            <input
              type="radio"
              name="walking-pace"
              value={option}
              checked={pace === option}
              onChange={() => onChange(option)}
              className="sr-only"
            />
            {WALKING_PACES[option].label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** Distance, walking time (with a pace setting), ascent and descent, and the highest and lowest points. */
export function RouteStats({ route }: { route: RouteDetail }) {
  const [units] = useDistanceUnits();
  const [pace, setPace] = useState<WalkingPace>(DEFAULT_WALKING_PACE);
  const height = (metres: number | null) => (metres === null ? "Unknown" : formatHeight(metres, units));

  return (
    <section aria-label="Route stats">
      <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-stone-200 bg-stone-200">
        <Stat
          label="Distance"
          value={formatDistance(route.distanceM, units)}
          detail={
            officialDistanceDiffers(route)
              ? `Official distance ${formatDistance(route.distanceOfficialM, units)}`
              : undefined
          }
        />
        <Stat
          label="Walking time"
          value={
            route.walkingSeconds === null
              ? "Unknown"
              : `about ${formatWalkingTime(walkingSecondsAtPace(route.walkingSeconds, pace))}`
          }
          detail={`${WALKING_PACES[pace].label} pace, without breaks`}
        />
        <Stat label="Ascent" value={height(route.ascentM)} />
        <Stat label="Descent" value={height(route.descentM)} />
        <Stat label="Highest point" value={height(route.maxEleM)} />
        <Stat label="Lowest point" value={height(route.minEleM)} />
      </dl>
      <PaceSetting pace={pace} onChange={setPace} />
    </section>
  );
}
