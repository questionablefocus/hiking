import { DISTANCE_UNITS, type DistanceUnits, useDistanceUnits } from "~/lib/distance-units";

const UNIT_OPTIONS = Object.keys(DISTANCE_UNITS) as DistanceUnits[];

export function UnitsToggle() {
  const [selectedUnits, setUnits] = useDistanceUnits();

  return (
    <fieldset className="flex rounded-lg border border-stone-300 p-0.5">
      <legend className="sr-only">Distance units</legend>
      {UNIT_OPTIONS.map((units) => (
        <label
          key={units}
          className="flex min-h-11 min-w-12 cursor-pointer items-center justify-center rounded-md px-3 text-sm font-semibold text-stone-700 transition-colors hover:bg-stone-100 has-checked:bg-accent-700 has-checked:text-white has-focus-visible:outline-2 has-focus-visible:outline-accent-600"
        >
          <input
            type="radio"
            name="distance-units"
            value={units}
            checked={selectedUnits === units}
            onChange={() => setUnits(units)}
            className="sr-only"
          />
          <span className="sr-only">{DISTANCE_UNITS[units].name}</span>
          <span aria-hidden="true">{DISTANCE_UNITS[units].abbreviation}</span>
        </label>
      ))}
    </fieldset>
  );
}
