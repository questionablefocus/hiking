import { DISTANCE_UNITS, type DistanceUnits, useDistanceUnits } from "~/lib/distance-units";
import { useIsHydrated } from "~/lib/use-is-hydrated";

const UNIT_OPTIONS = Object.keys(DISTANCE_UNITS) as DistanceUnits[];

/** Kilometres or miles, for every distance and height in the app. */
export function DistanceUnitsSetting() {
  const [selectedUnits, setUnits] = useDistanceUnits();
  const isHydrated = useIsHydrated();

  return (
    <fieldset disabled={!isHydrated} className="space-y-2">
      <legend className="text-lg font-semibold text-stone-900">Distance units</legend>
      <p className="text-sm text-stone-700">Heights follow: metres with kilometres, feet with miles.</p>
      <div className="flex w-fit rounded-lg border border-stone-300 p-0.5">
        {UNIT_OPTIONS.map((units) => (
          <label
            key={units}
            className="flex min-h-11 min-w-28 cursor-pointer items-center justify-center rounded-md px-4 font-semibold text-stone-700 transition-colors hover:bg-stone-100 has-checked:bg-accent-700 has-checked:text-white has-focus-visible:outline-2 has-focus-visible:outline-accent-600 has-disabled:cursor-wait"
          >
            <input
              type="radio"
              name="distance-units"
              value={units}
              checked={selectedUnits === units}
              onChange={() => setUnits(units)}
              className="sr-only"
            />
            {DISTANCE_UNITS[units].name}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
