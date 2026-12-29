import { useState } from "react";

import { type DistanceUnits, DISTANCE_UNITS, useDistanceUnits } from "~/lib/distance-units";
import { distanceInUnits, formatDistance } from "~/lib/format";
import type { RouteDetail } from "~/lib/route-data";
import { MOST_WALKING_DAYS, walkingDaysOf } from "~/lib/trip-plan";
import type { TripStretch } from "~/lib/trip-track";
import type { TripPlanState } from "~/lib/use-trip-plan";

import { PlaceKindChips } from "../PlaceKindChips";

const segmentClassName =
  "flex min-h-11 flex-1 cursor-pointer items-center justify-center rounded-md px-2 text-center text-sm font-semibold text-stone-700 hover:bg-stone-100 has-checked:bg-accent-700 has-checked:text-white has-focus-visible:outline-2 has-focus-visible:outline-accent-600";
const inputClassName =
  "min-h-11 w-full rounded-lg border border-stone-400 bg-white px-3 text-base text-stone-900 focus:border-accent-700 focus:outline-2 focus:outline-accent-600";
const secondaryButtonClassName =
  "min-h-11 rounded-lg border border-stone-300 px-3 text-sm font-semibold text-stone-800 hover:bg-stone-100 disabled:opacity-50";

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
 * A number someone types, showing the plan's value while they aren't typing. With `commitWhileTyping`, each valid
 * number they type changes the plan; otherwise it changes on Enter or leaving the field.
 */
function NumberField({
  label,
  value,
  min,
  max,
  step,
  commitWhileTyping,
  onCommit,
}: {
  label: string;
  value: number;
  min: number;
  max?: number;
  step: number;
  commitWhileTyping: boolean;
  onCommit: (value: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const parsed = (text: string) => {
    const number = Number(text);
    return text.trim() !== "" && Number.isFinite(number) && number >= min && (max === undefined || number <= max)
      ? number
      : null;
  };
  const commitDraft = () => {
    const number = draft === null ? null : parsed(draft);
    if (number !== null) onCommit(number);
    setDraft(null);
  };
  return (
    <label className="block">
      <span className="text-sm font-medium text-stone-800">{label}</span>
      <input
        type="number"
        inputMode="decimal"
        min={min}
        max={max}
        step={step}
        value={draft ?? String(value)}
        onChange={(event) => {
          setDraft(event.target.value);
          const number = parsed(event.target.value);
          if (commitWhileTyping && number !== null) onCommit(number);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") commitDraft();
        }}
        onBlur={commitDraft}
        className={inputClassName}
      />
    </label>
  );
}

/** How many walking days, or how far a day: setting one sets the other. */
function DaysControl({ plan, stretch, units }: { plan: TripPlanState; stretch: TripStretch; units: DistanceUnits }) {
  const walkingDays = walkingDaysOf(plan.inputs?.days ?? []).length;
  const lengthM = (stretch.toKm - stretch.fromKm) * 1000;
  const unit = DISTANCE_UNITS[units];
  const distancePerDay = Math.round(distanceInUnits(lengthM / Math.max(1, walkingDays), units) * 10) / 10;
  const shortestDayInUnits = Math.max(0.5, Math.ceil(distanceInUnits(lengthM / MOST_WALKING_DAYS, units) * 2) / 2);
  return (
    <div className="grid grid-cols-2 gap-2">
      <NumberField
        label="Days"
        value={walkingDays}
        min={1}
        max={MOST_WALKING_DAYS}
        step={1}
        commitWhileTyping
        onCommit={(days) => plan.setWalkingDays(Math.round(days))}
      />
      <NumberField
        label={`${unit.abbreviation} a day`}
        value={distancePerDay}
        min={shortestDayInUnits}
        step={0.5}
        commitWhileTyping={false}
        onCommit={(amount) => plan.setDistancePerDay((amount * unit.metresPerUnit) / 1000)}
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
              className={inputClassName}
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
              className={inputClassName}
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
          className={secondaryButtonClassName}
        >
          {pointedKm === null ? "Start here" : `Start at ${kmLabel(pointedKm)}`}
        </button>
        <button
          type="button"
          disabled={pointedKm === null}
          onClick={() => pointedKm !== null && onChange(stretch.fromKm, pointedKm)}
          className={secondaryButtonClassName}
        >
          {pointedKm === null ? "Finish here" : `Finish at ${kmLabel(pointedKm)}`}
        </button>
        <button
          type="button"
          onClick={() => onChange(0, routeEndKm)}
          className="min-h-11 rounded-lg px-3 text-sm font-semibold text-accent-700 underline underline-offset-2"
        >
          Whole route
        </button>
      </div>
      <p className="text-xs text-stone-600">
        To start or finish somewhere else, point at the elevation profile or the route on the map first.
      </p>
    </fieldset>
  );
}

/** The trip's shape, set by the person: how many days, which way, which stretch, and which places to show. */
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
  if (!inputs) return <p className="text-sm text-stone-700">Loading the route…</p>;

  return (
    <section aria-label="Trip settings" className="space-y-4 print:hidden">
      <DaysControl plan={plan} stretch={inputs} units={units} />
      <Segmented
        legend="Direction"
        name="direction"
        options={["forward", "reverse"] as const}
        selected={inputs.direction}
        labelFor={(direction) => (direction === "forward" ? "Official direction" : "Reverse")}
        onChange={plan.setDirection}
      />
      <StretchControl route={route} stretch={inputs} units={units} pointedKm={pointedKm} onChange={plan.setStretch} />
      <div className="space-y-1">
        <h3 className="font-semibold text-stone-900">Places near each night</h3>
        <p className="text-sm text-stone-700">
          Switch on the kinds of place you'd like to see near where each day ends, then star the ones you like.
        </p>
      </div>
      <PlaceKindChips
        shownCategories={plan.shownCategories}
        onToggle={plan.toggleCategory}
        radiusM={plan.radiusM}
        onRadiusChange={plan.setRadiusM}
        units={units}
      />
    </section>
  );
}
