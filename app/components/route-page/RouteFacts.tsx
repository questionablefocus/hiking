import { type DistanceUnits, useDistanceUnits } from "~/lib/distance-units";
import { formatDistance, formatHeight, formatMonthsShort, formatWalkingTime } from "~/lib/format";
import type { RouteDetail } from "~/lib/route-data";
import { type WalkingEffort, walkingEffortOf } from "~/lib/walking-time";

/** Official distances within this share of ours are treated as the same and not shown separately. */
const SAME_DISTANCE_TOLERANCE = 0.005;

interface Fact {
  label: string;
  value: string;
}

function officialDistanceDiffers(route: RouteDetail): route is RouteDetail & { distanceOfficialM: number } {
  return (
    route.distanceOfficialM !== null &&
    Math.abs(route.distanceOfficialM - route.distanceM) / route.distanceM > SAME_DISTANCE_TOLERANCE
  );
}

function effortOf(route: RouteDetail): WalkingEffort | null {
  return route.walkingSeconds === null ? null : walkingEffortOf(route.walkingSeconds, route.thruHikeTimeFactor);
}

/**
 * How long the route takes: in a word or two for the key facts (the cells are narrow on a phone), and then how that's
 * worked out, for "More about the route".
 */
function timeFacts(
  effort: WalkingEffort | null,
  route: RouteDetail,
  units: DistanceUnits,
): { key: Fact; more: Fact[] } {
  if (effort === null) return { key: { label: "Walking time", value: "Unknown" }, more: [] };
  const walking = { label: "Walking time", value: `about ${formatWalkingTime(effort.walkingSeconds)}` };
  switch (effort.kind) {
    case "thru-hike": {
      const { walkingDays, restDays, months } = effort.thruHike;
      return {
        key: { label: "Thru-hike", value: formatMonthsShort(months) },
        more: [{ label: "As a thru-hike", value: `${walkingDays} walking days and ${restDays} rest days` }, walking],
      };
    }
    case "multi-day": {
      const aDay = formatDistance(route.distanceM / effort.days, units);
      return {
        key: { label: "Days", value: `${effort.days}` },
        more: [{ label: "Recommended", value: `${effort.days} days, about ${aDay} a day` }, walking],
      };
    }
    case "day":
      return {
        key: { label: "Walking time", value: formatWalkingTime(effort.walkingSeconds) },
        more: [{ ...walking, value: `${walking.value}, without breaks` }],
      };
  }
}

/** The three facts that matter most, at the top of the page: distance, how long it takes, and the climb. */
export function RouteKeyFacts({ route }: { route: RouteDetail }) {
  const [units] = useDistanceUnits();
  const facts: Fact[] = [
    { label: "Distance", value: formatDistance(route.distanceM, units) },
    timeFacts(effortOf(route), route, units).key,
    { label: "Ascent", value: route.ascentM === null ? "Unknown" : formatHeight(route.ascentM, units) },
  ];
  return (
    <section aria-label="Route stats">
      <dl className="grid grid-cols-3 gap-px overflow-hidden rounded-lg border border-stone-200 bg-stone-200">
        {facts.map(({ label, value }) => (
          <div key={label} className="bg-white px-3 py-2">
            <dt className="text-xs font-semibold tracking-wide text-stone-600 uppercase">{label}</dt>
            <dd className="text-lg font-bold text-stone-900">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/** Everything else about the route's length, time and heights, for the "More about the route" fold. */
export function RouteMoreFacts({ route }: { route: RouteDetail }) {
  const [units] = useDistanceUnits();
  const height = (metres: number | null) => (metres === null ? "Unknown" : formatHeight(metres, units));
  const facts: Fact[] = [
    ...(officialDistanceDiffers(route)
      ? [{ label: "Official distance", value: formatDistance(route.distanceOfficialM, units) }]
      : []),
    ...timeFacts(effortOf(route), route, units).more,
    { label: "Descent", value: height(route.descentM) },
    { label: "Highest point", value: height(route.maxEleM) },
    { label: "Lowest point", value: height(route.minEleM) },
  ];
  return (
    <dl aria-label="More route stats" className="divide-y divide-stone-200 text-sm">
      {facts.map(({ label, value }) => (
        <div key={label} className="flex justify-between gap-3 py-2">
          <dt className="text-stone-700">{label}</dt>
          <dd className="text-right font-semibold text-stone-900">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
