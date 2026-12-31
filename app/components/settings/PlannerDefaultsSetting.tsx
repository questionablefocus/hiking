import { useDistanceUnits } from "~/lib/distance-units";
import { ALL_PLACE_KIND_GROUPS, PLACE_CATEGORIES, type PlaceCategory } from "~/lib/place-data";
import { DAY_DISTANCE_LIMITS_M } from "~/lib/settings";
import { useSettings } from "~/lib/use-settings";

import { DistanceField } from "../NumberField";
import { PlaceKindChips } from "../PlaceKindChips";

/** Where a new plan's first split comes from, if someone hasn't said: a usual 20 km a day. */
const FIRST_USUAL_DAY_DISTANCE_M = 20000;

const choiceClassName =
  "flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-1 text-sm font-medium text-stone-800 has-focus-visible:outline-2 has-focus-visible:outline-accent-600";

/** How a new plan splits the route into days: each route's recommended days, or someone's usual distance a day. */
function DayDistanceSetting() {
  const [{ dayDistanceM }, changeSettings] = useSettings();
  const [units] = useDistanceUnits();

  return (
    <fieldset className="space-y-1">
      <legend className="font-semibold text-stone-900">Days to start with</legend>
      <label className={choiceClassName}>
        <input
          type="radio"
          name="day-distance"
          checked={dayDistanceM === null}
          onChange={() => changeSettings({ dayDistanceM: null })}
          className="size-5 accent-accent-700"
        />
        The route&apos;s recommended days
      </label>
      <label className={choiceClassName}>
        <input
          type="radio"
          name="day-distance"
          checked={dayDistanceM !== null}
          onChange={() => changeSettings({ dayDistanceM: FIRST_USUAL_DAY_DISTANCE_M })}
          className="size-5 accent-accent-700"
        />
        My usual distance a day
      </label>
      {dayDistanceM !== null && (
        <DistanceField
          label={`Usual distance a day (${units === "mi" ? "miles" : "km"})`}
          valueM={dayDistanceM}
          minM={DAY_DISTANCE_LIMITS_M.shortest}
          maxM={DAY_DISTANCE_LIMITS_M.longest}
          units={units}
          onCommit={(metres) => changeSettings({ dayDistanceM: metres })}
          className="ml-8 w-48"
        />
      )}
    </fieldset>
  );
}

/** The kinds of place the planner shows near each night to start with. */
function NightPlacesSetting() {
  const [{ nightPlaceCategories }, changeSettings] = useSettings();
  const [units] = useDistanceUnits();
  const shownCategories = new Set(nightPlaceCategories);

  function toggle(category: PlaceCategory) {
    const isShown = (kind: PlaceCategory) =>
      kind === category ? !shownCategories.has(kind) : shownCategories.has(kind);
    // In the usual order, as they're read back.
    changeSettings({ nightPlaceCategories: PLACE_CATEGORIES.filter(isShown) });
  }

  return (
    <div className="space-y-2">
      <h4 className="font-semibold text-stone-900">Places near each night</h4>
      <p className="text-sm text-stone-700">
        Shown near where each day ends, within the distance chosen for places along routes. You can still change them in
        each plan.
      </p>
      <PlaceKindChips
        shownCategories={shownCategories}
        onToggle={toggle}
        units={units}
        groups={ALL_PLACE_KIND_GROUPS}
      />
    </div>
  );
}

/** What a new plan starts with in the planner. A saved plan keeps its own days and places. */
export function PlannerDefaultsSetting() {
  return (
    <section aria-labelledby="planner-defaults-setting" className="space-y-4">
      <h3 id="planner-defaults-setting" className="text-lg font-semibold text-stone-900">
        Planning a trip
      </h3>
      <p className="text-sm text-stone-700">What a new plan starts with. A saved plan keeps its own.</p>
      <DayDistanceSetting />
      <NightPlacesSetting />
    </section>
  );
}
