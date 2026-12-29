import { useState } from "react";

import type { DistanceUnits } from "~/lib/distance-units";
import { formatDistance } from "~/lib/format";
import { SHORTEST_DAY_KM } from "~/lib/trip-plan";
import type { ElevationProfile } from "~/lib/walking-time";

/** The shortest a day can be dragged to, and the least it leaves the next day. */
export const SHORTEST_DAY_M = SHORTEST_DAY_KM * 1000;

/** A walking day's stretch: route km where it starts and ends, in walking order, and its length. */
export interface DayStretch {
  fromKm: number;
  toKm: number;
  distanceM: number;
}

/** A day's heights as a small filled line, in walking order. Decoration: the numbers are in the day's stats. */
export function MiniProfile({ profile, day }: { profile: ElevationProfile; day: DayStretch }) {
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
        min={SHORTEST_DAY_M}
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
