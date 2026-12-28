import { DISTANCE_UNITS, useDistanceUnits } from "~/lib/distance-units";

export function RouteSearchPlaceholder() {
  const [units] = useDistanceUnits();

  return (
    <div className="space-y-2 p-4">
      <h2 className="text-lg font-semibold">Search routes</h2>
      <p className="text-stone-700">Coming soon: search and browse official, named hiking routes.</p>
      <p className="text-sm text-stone-500">{`Distances will be shown in ${DISTANCE_UNITS[units].pluralNoun}.`}</p>
    </div>
  );
}
