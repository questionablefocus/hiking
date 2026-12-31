import { useCallback } from "react";

import type { DistanceUnits } from "./distance-unit-definitions";
import { useSettings } from "./use-settings";

export { DEFAULT_DISTANCE_UNITS, DISTANCE_UNITS, type DistanceUnits } from "./distance-unit-definitions";

/** The distance units in use (chosen on /settings), and a way to change them. */
export function useDistanceUnits(): [DistanceUnits, (units: DistanceUnits) => void] {
  const [settings, changeSettings] = useSettings();
  const setUnits = useCallback((units: DistanceUnits) => changeSettings({ distanceUnits: units }), [changeSettings]);
  return [settings.distanceUnits, setUnits];
}
