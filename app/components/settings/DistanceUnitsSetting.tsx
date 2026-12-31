import { DISTANCE_UNITS, type DistanceUnits, useDistanceUnits } from "~/lib/distance-units";

import { SegmentedControl } from "../SegmentedControl";

const UNIT_OPTIONS = (Object.keys(DISTANCE_UNITS) as DistanceUnits[]).map((units) => ({
  value: units,
  label: DISTANCE_UNITS[units].name,
}));

/** Kilometres or miles, for every distance and height in the app. */
export function DistanceUnitsSetting() {
  const [selectedUnits, setUnits] = useDistanceUnits();

  return (
    <SegmentedControl
      legend={<h3 className="text-lg font-semibold text-stone-900">Distance units</h3>}
      legendClassName=""
      description={<p className="text-sm text-stone-700">Heights follow: metres with kilometres, feet with miles.</p>}
      name="distance-units"
      options={UNIT_OPTIONS}
      value={selectedUnits}
      onChange={setUnits}
      fieldsetClassName="space-y-2"
      groupClassName="flex w-fit rounded-lg border border-stone-300 p-0.5"
      optionClassName="flex min-h-11 min-w-28 cursor-pointer items-center justify-center rounded-md px-4 font-semibold text-stone-700 transition-colors hover:bg-stone-100 has-checked:bg-accent-700 has-checked:text-white has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent-600 has-disabled:cursor-wait"
    />
  );
}
