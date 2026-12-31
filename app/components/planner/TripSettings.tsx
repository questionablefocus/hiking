import { type DistanceUnits, DISTANCE_UNITS, useDistanceUnits } from "~/lib/distance-units";
import { formatDistance, formatRoundDistance } from "~/lib/format";
import { PLACE_KIND_PLURALS, placeKindGroupsFor } from "~/lib/place-data";
import type { RouteDetail } from "~/lib/route-data";
import { mostWalkingDaysFor, walkingDaysOf } from "~/lib/trip-plan";
import type { TripStretch } from "~/lib/trip-track";
import type { TripPlanState } from "~/lib/use-trip-plan";

import { LINK_BUTTON_CLASS_NAME, SECONDARY_BUTTON_CLASS_NAME } from "../button-styles";
import { Fold } from "../Fold";
import { INPUT_CLASS_NAME } from "../form-styles";
import { DistanceField, NumberField } from "../NumberField";
import { PlaceKindChips, PlacesRadiusChoice } from "../PlaceKindChips";
import { TextLink } from "../TextLink";

const segmentClassName =
  "flex min-h-11 flex-1 cursor-pointer items-center justify-center rounded-md px-2 text-center text-sm font-semibold text-stone-700 hover:bg-stone-100 has-checked:bg-accent-700 has-checked:text-white has-focus-visible:outline-2 has-focus-visible:outline-accent-600";

function Segmented<T extends string>({
  legend,
  name,
  options,
  selected,
  labelFor,
  onChange,
}: {
  legend: string;
  name: string;
  options: readonly T[];
  selected: T;
  labelFor: (option: T) => string;
  onChange: (option: T) => void;
}) {
  return (
    <fieldset>
      <legend className="text-sm font-medium text-stone-800">{legend}</legend>
      <div className="mt-1 flex rounded-lg border border-stone-300 p-0.5">
        {options.map((option) => (
          <label key={option} className={segmentClassName}>
            <input
              type="radio"
              name={name}
              checked={option === selected}
              onChange={() => onChange(option)}
              className="sr-only"
            />
            {labelFor(option)}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/**
 * How many walking days, or how far a day: setting one sets the other. As many days as fit with none shorter than
 * 0.5 km: a whole Pacific Crest Trail in 150 to 200 days is fine.
 */
function DaysControl({ plan, stretch, units }: { plan: TripPlanState; stretch: TripStretch; units: DistanceUnits }) {
  const walkingDays = walkingDaysOf(plan.inputs.days).length;
  const lengthM = (stretch.toKm - stretch.fromKm) * 1000;
  const mostWalkingDays = mostWalkingDaysFor(stretch);
  return (
    <div className="grid grid-cols-2 gap-2">
      <NumberField
        label="Days"
        value={walkingDays}
        min={1}
        max={mostWalkingDays}
        step={1}
        onCommit={(days) => plan.setWalkingDays(Math.round(days))}
      />
      <DistanceField
        label={`${DISTANCE_UNITS[units].abbreviation} a day`}
        valueM={lengthM / Math.max(1, walkingDays)}
        minM={lengthM / mostWalkingDays}
        units={units}
        onCommit={(metres) => plan.setDistancePerDay(metres / 1000)}
      />
    </div>
  );
}

/** Where each stage starts, in route km, from their lengths in order. */
function stageStarts(route: RouteDetail): { name: string; km: number }[] {
  let km = 0;
  return route.stages.map((stage) => {
    const start = { name: stage.name, km };
    km += stage.distanceM / 1000;
    return start;
  });
}

function StretchControl({
  route,
  stretch,
  units,
  pointedKm,
  onChange,
}: {
  route: RouteDetail;
  stretch: TripStretch;
  units: DistanceUnits;
  pointedKm: number | null;
  onChange: (fromKm: number, toKm: number) => void;
}) {
  const routeEndKm = Math.max(route.distanceM / 1000, stretch.toKm);
  const stages = stageStarts(route);
  const stageEnds = stages.map((stage, index) => ({ name: stage.name, km: stages[index + 1]?.km ?? routeEndKm }));
  const kmLabel = (km: number) => formatDistance(km * 1000, units);

  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium text-stone-800">Which stretch</legend>
      <p className="text-sm text-stone-700">
        {`From ${kmLabel(stretch.fromKm)} to ${kmLabel(stretch.toKm)} along the route (${kmLabel(stretch.toKm - stretch.fromKm)})`}
      </p>
      {stages.length > 0 && (
        <div className="grid grid-cols-2 gap-2">
          <label>
            <span className="text-sm text-stone-800">Start at</span>
            <select
              className={INPUT_CLASS_NAME}
              value={stages.find((stage) => Math.abs(stage.km - stretch.fromKm) < 0.05)?.km ?? ""}
              onChange={(event) => onChange(Number(event.target.value), stretch.toKm)}
            >
              <option value="" disabled>
                A point on the route
              </option>
              {stages.map((stage) => (
                <option key={stage.name} value={stage.km}>{`Start of ${stage.name}`}</option>
              ))}
            </select>
          </label>
          <label>
            <span className="text-sm text-stone-800">Finish at</span>
            <select
              className={INPUT_CLASS_NAME}
              value={stageEnds.find((stage) => Math.abs(stage.km - stretch.toKm) < 0.05)?.km ?? ""}
              onChange={(event) => onChange(stretch.fromKm, Number(event.target.value))}
            >
              <option value="" disabled>
                A point on the route
              </option>
              {stageEnds.map((stage) => (
                <option key={stage.name} value={stage.km}>{`End of ${stage.name}`}</option>
              ))}
            </select>
          </label>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={pointedKm === null}
          onClick={() => pointedKm !== null && onChange(pointedKm, stretch.toKm)}
          className={SECONDARY_BUTTON_CLASS_NAME}
        >
          {pointedKm === null ? "Start here" : `Start at ${kmLabel(pointedKm)}`}
        </button>
        <button
          type="button"
          disabled={pointedKm === null}
          onClick={() => pointedKm !== null && onChange(stretch.fromKm, pointedKm)}
          className={SECONDARY_BUTTON_CLASS_NAME}
        >
          {pointedKm === null ? "Finish here" : `Finish at ${kmLabel(pointedKm)}`}
        </button>
        <button type="button" onClick={() => onChange(0, routeEndKm)} className={`${LINK_BUTTON_CLASS_NAME} px-3`}>
          Whole route
        </button>
      </div>
      <p className="text-xs text-stone-600">
        To start or finish somewhere else, point at the elevation profile or the route on the map first.
      </p>
    </fieldset>
  );
}

function stretchDetail(route: RouteDetail, { direction, fromKm, toKm }: TripStretch, units: DistanceUnits): string {
  const isWholeRoute = fromKm <= 0 && toKm >= route.distanceM / 1000 - 0.05;
  const stretch = isWholeRoute
    ? "Whole route"
    : `${formatDistance(fromKm * 1000, units)} to ${formatDistance(toKm * 1000, units)}`;
  return `${stretch}, ${direction === "forward" ? "official direction" : "reverse"}`;
}

/** "Campsites, Hostels and albergues · within 2 km", or what to do when nothing is switched on. */
function placesDetail(plan: TripPlanState, units: DistanceUnits): string {
  if (plan.shownCategories.size === 0) return "None switched on";
  const kinds = [...plan.shownCategories].map((category) => PLACE_KIND_PLURALS[category]).join(", ");
  return `${kinds} · within ${formatRoundDistance(plan.radiusM, units)}`;
}

/**
 * The trip's shape, set by the person: how many days first, then which stretch and which way, and which places to show
 * near each night, each folded away behind what's chosen.
 */
export function TripSettings({
  route,
  plan,
  pointedKm,
}: {
  route: RouteDetail;
  plan: TripPlanState;
  /** A point on the route someone is pointing at on the profile or map, to start or finish there. */
  pointedKm: number | null;
}) {
  const [units] = useDistanceUnits();
  const { inputs } = plan;

  return (
    <section aria-label="Trip settings" className="space-y-4 print:hidden">
      <DaysControl plan={plan} stretch={inputs} units={units} />
      <div className="-mx-4 border-b border-stone-200 px-4">
        <Fold title="Stretch and direction" detail={stretchDetail(route, inputs, units)}>
          <div className="space-y-4">
            <Segmented
              legend="Direction"
              name="direction"
              options={["forward", "reverse"] as const}
              selected={inputs.direction}
              labelFor={(direction) => (direction === "forward" ? "Official direction" : "Reverse")}
              onChange={plan.setDirection}
            />
            <StretchControl
              route={route}
              stretch={inputs}
              units={units}
              pointedKm={pointedKm}
              onChange={plan.setStretch}
            />
          </div>
        </Fold>
        <Fold title="Places near each night" detail={placesDetail(plan, units)}>
          <div className="space-y-3">
            <p className="text-sm text-stone-700">
              Switch on the kinds of place you&apos;d like near where each day ends, then star the ones you like. New
              plans start with <TextLink href="/settings">your settings</TextLink>.
            </p>
            <PlaceKindChips
              shownCategories={plan.shownCategories}
              onToggle={plan.toggleCategory}
              groups={placeKindGroupsFor(route.countries)}
            />
            <PlacesRadiusChoice radiusM={plan.radiusM} onChange={plan.setRadiusM} units={units} />
          </div>
        </Fold>
      </div>
    </section>
  );
}
