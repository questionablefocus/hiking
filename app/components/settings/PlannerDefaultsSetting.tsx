import { DISTANCE_UNITS, useDistanceUnits } from "~/lib/distance-units";
import { type NewPlanDays, USUAL_DAY_DISTANCE_M } from "~/lib/settings";
import { useSettings } from "~/lib/use-settings";

import { DistanceField } from "../NumberField";
import { PlaceKindsSetting } from "./PlaceKindsSetting";

const choiceClassName =
  "flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-1 text-sm font-medium text-stone-800 has-focus-visible:outline-2 has-focus-visible:outline-accent-600";

const NEW_PLAN_DAYS_LABELS: Record<NewPlanDays, string> = {
  recommended: "The route's recommended days",
  usualDistance: "My usual distance a day",
};

/** How a new plan splits the route into days: each route's recommended days, or someone's usual distance a day. */
function NewPlanDaysSetting() {
  const [{ newPlanDays, usualDayDistanceM }, changeSettings] = useSettings();
  const [units] = useDistanceUnits();

  return (
    <fieldset className="space-y-1">
      <legend className="font-semibold text-stone-900">Days to start with</legend>
      {(["recommended", "usualDistance"] as const).map((choice) => (
        <label key={choice} className={choiceClassName}>
          <input
            type="radio"
            name="new-plan-days"
            checked={newPlanDays === choice}
            onChange={() => changeSettings({ newPlanDays: choice })}
            className="size-5 accent-accent-700"
          />
          {NEW_PLAN_DAYS_LABELS[choice]}
        </label>
      ))}
      {newPlanDays === "usualDistance" && (
        <DistanceField
          label={`Usual distance a day (${DISTANCE_UNITS[units].abbreviation})`}
          valueM={usualDayDistanceM}
          minM={USUAL_DAY_DISTANCE_M.shortest}
          maxM={USUAL_DAY_DISTANCE_M.longest}
          units={units}
          onCommit={(metres) => changeSettings({ usualDayDistanceM: metres })}
          className="ml-8 w-48"
        />
      )}
    </fieldset>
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
      <NewPlanDaysSetting />
      <div className="space-y-2">
        <h4 className="font-semibold text-stone-900">Places near each night</h4>
        <p className="text-sm text-stone-700">
          Shown near where each day ends, within the distance chosen for places along routes. You can still change them
          in each plan.
        </p>
        <PlaceKindsSetting setting="nightPlaceCategories" />
      </div>
    </section>
  );
}
