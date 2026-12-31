import { type DistanceUnits, useDistanceUnits } from "~/lib/distance-units";
import { formatDistance, formatHeight, formatMonths, formatWalkingTime } from "~/lib/format";
import type { RouteDetail } from "~/lib/route-data";
import { isMultiDay, isThruHike, recommendedDays, thruHikeOf } from "~/lib/walking-time";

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

/** How long the route takes, in a word or two: days, a thru-hike's months, or a day walk's hours. */
function timeFact(route: RouteDetail): Fact {
  if (route.walkingSeconds === null) return { label: "Walking time", value: "Unknown" };
  if (isThruHike(route.walkingSeconds)) {
    return {
      label: "Thru-hike",
      value: formatMonths(thruHikeOf(route.walkingSeconds, route.thruHikeTimeFactor).months),
    };
  }
  if (isMultiDay(route.walkingSeconds)) return { label: "Days", value: `${recommendedDays(route.walkingSeconds)}` };
  // "About" is in the fold below: the cell is narrow on a phone.
  return { label: "Walking time", value: formatWalkingTime(route.walkingSeconds) };
}

/** The rest of the time: how it's worked out, in a sentence or two. */
function timeDetails(route: RouteDetail, units: DistanceUnits): Fact[] {
  if (route.walkingSeconds === null) return [];
  const walking = `about ${formatWalkingTime(route.walkingSeconds)}`;
  if (isThruHike(route.walkingSeconds)) {
    const { walkingDays, restDays } = thruHikeOf(route.walkingSeconds, route.thruHikeTimeFactor);
    return [
      { label: "As a thru-hike", value: `${walkingDays} walking days and ${restDays} rest days` },
      { label: "Walking time", value: walking },
    ];
  }
  if (isMultiDay(route.walkingSeconds)) {
    const days = recommendedDays(route.walkingSeconds);
    return [
      { label: "Recommended", value: `${days} days, about ${formatDistance(route.distanceM / days, units)} a day` },
      { label: "Walking time", value: walking },
    ];
  }
  return [{ label: "Walking time", value: `${walking}, without breaks` }];
}

/** The three facts that matter most, at the top of the page: distance, how long it takes, and the climb. */
export function RouteKeyFacts({ route }: { route: RouteDetail }) {
  const [units] = useDistanceUnits();
  const facts: Fact[] = [
    { label: "Distance", value: formatDistance(route.distanceM, units) },
    timeFact(route),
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
    ...timeDetails(route, units),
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
