import { memo, useState } from "react";

import type { DistanceUnits } from "~/lib/distance-unit-definitions";
import { formatDistance, formatHeight, formatWalkingTime } from "~/lib/format";
import { lastIndexAtMost } from "~/lib/route-measure";
import { DAY_DISTANCE_STEP_KM, hasEffort, SHORTEST_DAY_KM, type WalkingDayOutline } from "~/lib/trip-plan";
import { NOT_LOADED_YET } from "~/lib/trip-summary";
import type { ElevationProfile } from "~/lib/walking-time";

/** The shortest a day can be dragged to, and the least it leaves the next day. */
export const SHORTEST_DAY_M = SHORTEST_DAY_KM * 1000;

/** A walking day's stretch: route km where it starts and ends, in walking order, and its length. */
export interface DayStretch {
  fromKm: number;
  toKm: number;
  distanceM: number;
}

/** The profile's samples from `lowM` to `highM` along the route, found by binary search (a long trail has 170,000). */
function samplesBetween(profile: ElevationProfile, lowM: number, highM: number) {
  const distances = profile.distances_m;
  const lastIndex = distances.length - 1;
  const atOrBeforeLow = lastIndexAtMost(distances, lowM, 0, lastIndex);
  const first = distances[atOrBeforeLow] < lowM ? atOrBeforeLow + 1 : atOrBeforeLow;
  const last = lastIndexAtMost(distances, highM, 0, lastIndex);
  const samples: { distanceM: number; heightM: number }[] = [];
  for (let index = first; index <= last; index++) {
    samples.push({ distanceM: distances[index], heightM: profile.elevations_m[index] });
  }
  return samples;
}

/**
 * A day's heights as a small filled line, in walking order. Decoration: the numbers are in the day's stats.
 * Memoised, since a long trip's itinerary has a profile for each of its 150 or more days.
 */
export const MiniProfile = memo(function MiniProfile({ profile, day }: { profile: ElevationProfile; day: DayStretch }) {
  const lowKm = Math.min(day.fromKm, day.toKm);
  const highKm = Math.max(day.fromKm, day.toKm);
  if (highKm <= lowKm) return null;
  const samples = samplesBetween(profile, lowKm * 1000, highKm * 1000);
  if (samples.length < 2) return null;
  let lowest = Number.POSITIVE_INFINITY;
  let highest = Number.NEGATIVE_INFINITY;
  for (const sample of samples) {
    if (sample.heightM < lowest) lowest = sample.heightM;
    if (sample.heightM > highest) highest = sample.heightM;
  }
  const range = Math.max(50, highest - lowest);
  const reverse = day.fromKm > day.toKm;
  const step = Math.max(1, Math.floor(samples.length / 200));
  const points: string[] = [];
  const lastIndex = samples.length - 1;
  for (let index = 0; index <= lastIndex; index += step) {
    const { distanceM, heightM } = samples[index];
    const share = (distanceM / 1000 - lowKm) / (highKm - lowKm);
    points.push(
      `${((reverse ? 1 - share : share) * 100).toFixed(2)},${(40 - ((heightM - lowest) / range) * 36).toFixed(2)}`,
    );
  }
  if (lastIndex % step !== 0) {
    const { distanceM, heightM } = samples[lastIndex];
    const share = (distanceM / 1000 - lowKm) / (highKm - lowKm);
    points.push(
      `${((reverse ? 1 - share : share) * 100).toFixed(2)},${(40 - ((heightM - lowest) / range) * 36).toFixed(2)}`,
    );
  }
  if (reverse) points.reverse();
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
});

/**
 * Drag (or use the arrow keys) to end the day sooner or later, up to where the next day ends. The days after it
 * are re-planned once it's let go.
 */
export function DayEndSlider({
  day,
  longestDistanceM,
  units,
  onMove,
}: {
  day: DayStretch;
  longestDistanceM: number;
  units: DistanceUnits;
  /** Called with how far the day should go, in metres, once it's let go. */
  onMove: (distanceM: number) => void;
}) {
  const [draggedDistanceM, setDraggedDistanceM] = useState<number | null>(null);
  const shownDistanceM = draggedDistanceM ?? day.distanceM;
  const commit = () => {
    if (draggedDistanceM === null) return;
    onMove(draggedDistanceM);
    setDraggedDistanceM(null);
  };
  return (
    <label className="block">
      <span className="text-sm text-stone-800">{`Move this day's end: ${formatDistance(shownDistanceM, units)} today`}</span>
      <input
        type="range"
        min={SHORTEST_DAY_M}
        max={Math.max(SHORTEST_DAY_M, Math.round(longestDistanceM))}
        step={DAY_DISTANCE_STEP_KM * 1000}
        value={Math.round(shownDistanceM)}
        onChange={(event) => setDraggedDistanceM(Number(event.target.value))}
        onPointerUp={commit}
        onPointerCancel={commit}
        onKeyUp={commit}
        onBlur={commit}
        className="h-11 w-full accent-accent-700"
      />
    </label>
  );
}

/** How deep a day's heading is: under a saved plan's title (h3), an itinerary heading (h4), or a 10-day block (h5). */
export type DayHeadingLevel = "h3" | "h4" | "h5";

/**
 * A walking day's number, where it goes, and how hard it is: distance, climb and walking time. Without the profile
 * yet (a saved plan's page before it loads), the climb and time are placeholders in the same places.
 */
export function DayHeading({
  day,
  units,
  headingLevel: Heading = "h4",
}: {
  day: WalkingDayOutline;
  units: DistanceUnits;
  headingLevel?: DayHeadingLevel;
}) {
  const effort = hasEffort(day) ? day : null;
  const facts = [
    formatDistance(day.distanceM, units),
    `↑ ${effort ? formatHeight(effort.ascentM, units) : NOT_LOADED_YET}`,
    `↓ ${effort ? formatHeight(effort.descentM, units) : NOT_LOADED_YET}`,
    `about ${effort ? formatWalkingTime(effort.walkingSeconds) : NOT_LOADED_YET}`,
  ];
  return (
    <>
      <Heading className="font-bold text-stone-900">{`Day ${day.dayNumber}`}</Heading>
      <p className="text-sm text-stone-700">
        {`${formatDistance(day.fromKm * 1000, units)} to ${formatDistance(day.toKm * 1000, units)} along the route`}
      </p>
      <p className="font-semibold text-stone-900">{facts.join(" · ")}</p>
    </>
  );
}

/** A rest day's heading and where it's spent. */
export function RestDayHeading({
  dayNumber,
  afterNight,
  headingLevel: Heading = "h4",
}: {
  dayNumber: number;
  afterNight: number;
  headingLevel?: DayHeadingLevel;
}) {
  return (
    <>
      <Heading className="font-bold text-stone-900">{`Day ${dayNumber}: rest day`}</Heading>
      <p className="text-sm text-stone-700">{`Another night where night ${afterNight} was spent.`}</p>
    </>
  );
}
