import { type DistanceUnits, useDistanceUnits } from "~/lib/distance-units";
import { formatDistance, formatHeight, formatMonths, formatWalkingTime } from "~/lib/format";
import type { RouteDetail } from "~/lib/route-data";
import { isMultiDay, isThruHike, recommendedDays, thruHikeOf } from "~/lib/walking-time";

/** Official distances within this share of ours are treated as the same and not shown separately. */
const SAME_DISTANCE_TOLERANCE = 0.005;

interface StatProps {
  label: string;
  value: string;
  details?: string[];
}

function Stat({ label, value, details }: StatProps) {
  return (
    <div className="bg-white p-3">
      <dt className="text-xs font-semibold tracking-wide text-stone-600 uppercase">{label}</dt>
      <dd className="text-lg font-bold text-stone-900">{value}</dd>
      {details?.map((detail) => (
        <dd key={detail} className="text-xs text-stone-600">
          {detail}
        </dd>
      ))}
    </div>
  );
}

function officialDistanceDiffers(route: RouteDetail): route is RouteDetail & { distanceOfficialM: number } {
  return (
    route.distanceOfficialM !== null &&
    Math.abs(route.distanceOfficialM - route.distanceM) / route.distanceM > SAME_DISTANCE_TOLERANCE
  );
}

function walkingStat(route: RouteDetail, units: DistanceUnits): StatProps {
  if (route.walkingSeconds === null) return { label: "Walking time", value: "Unknown" };
  const walkingTime = `about ${formatWalkingTime(route.walkingSeconds)} walking`;
  if (!isMultiDay(route.walkingSeconds)) {
    return {
      label: "Walking time",
      value: `about ${formatWalkingTime(route.walkingSeconds)}`,
      details: ["without breaks"],
    };
  }
  if (isThruHike(route.walkingSeconds)) {
    const { walkingDays, restDays, months } = thruHikeOf(route.walkingSeconds, route.thruHikeTimeFactor);
    return {
      label: "Thru-hike",
      value: formatMonths(months),
      details: [`${walkingDays} walking days and ${restDays} rest days`, walkingTime],
    };
  }
  const days = recommendedDays(route.walkingSeconds);
  return {
    label: "Recommended",
    value: `${days} days`,
    details: [`about ${formatDistance(route.distanceM / days, units)} a day`, walkingTime],
  };
}

/**
 * Distance, the recommended number of days (or, for a day route, its walking time), ascent and descent, and the
 * highest and lowest points.
 */
export function RouteStats({ route }: { route: RouteDetail }) {
  const [units] = useDistanceUnits();
  const height = (metres: number | null) => (metres === null ? "Unknown" : formatHeight(metres, units));

  return (
    <section aria-label="Route stats">
      <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-stone-200 bg-stone-200">
        <Stat
          label="Distance"
          value={formatDistance(route.distanceM, units)}
          details={
            officialDistanceDiffers(route)
              ? [`Official distance ${formatDistance(route.distanceOfficialM, units)}`]
              : []
          }
        />
        <Stat {...walkingStat(route, units)} />
        <Stat label="Ascent" value={height(route.ascentM)} />
        <Stat label="Descent" value={height(route.descentM)} />
        <Stat label="Highest point" value={height(route.maxEleM)} />
        <Stat label="Lowest point" value={height(route.minEleM)} />
      </dl>
    </section>
  );
}
