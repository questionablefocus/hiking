import { type DistanceUnits, DISTANCE_UNITS, useDistanceUnits } from "~/lib/distance-units";
import { distanceInUnits, formatDistance, formatRoundDistance } from "~/lib/format";
import type { RouteDetail } from "~/lib/route-data";
import type { OvernightPreference, TripInputs, TripPace } from "~/lib/trip-planner";
import type { TripPlanner } from "~/lib/use-trip-planner";

const OVERNIGHT_DISTANCE_CHOICES_M = [1000, 2000, 5000];
const INDOOR_EVERY_CHOICES = [null, 2, 3, 4] as const;
const PREFERENCE_LABELS: Record<OvernightPreference, string> = {
  any: "Anywhere",
  campsites: "Campsites",
  indoor: "Indoors",
};

const segmentClassName =
  "flex min-h-11 flex-1 cursor-pointer items-center justify-center rounded-md px-2 text-center text-sm font-semibold text-stone-700 hover:bg-stone-100 has-checked:bg-accent-700 has-checked:text-white has-focus-visible:outline-2 has-focus-visible:outline-accent-600";
const inputClassName =
  "min-h-11 w-full rounded-lg border border-stone-400 bg-white px-3 text-base text-stone-900 focus:border-accent-700 focus:outline-2 focus:outline-accent-600";

function Segmented<T extends string | number | null>({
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
          <label key={String(option)} className={segmentClassName}>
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

type PaceKind = TripPace["kind"];
const PACE_KINDS: PaceKind[] = ["days", "distance", "time"];

function paceAmount(pace: TripPace, units: DistanceUnits): number {
  if (pace.kind === "days") return pace.days;
  if (pace.kind === "time") return pace.hours;
  return Math.round(distanceInUnits(pace.km * 1000, units) * 10) / 10;
}

function paceFrom(kind: PaceKind, amount: number, units: DistanceUnits): TripPace {
  if (kind === "days") return { kind, days: Math.max(1, Math.round(amount)) };
  if (kind === "time") return { kind, hours: amount };
  return { kind, km: (amount * DISTANCE_UNITS[units].metresPerUnit) / 1000 };
}

/** A sensible starting amount when switching how the trip is paced, so the plan stays about the same length. */
function equivalentPace(kind: PaceKind, planner: TripPlanner): TripPace {
  const walkingDays = planner.plan?.days.filter((day) => day.kind === "walk").length ?? 1;
  const distanceKm = (planner.plan?.distanceM ?? 0) / 1000;
  const hours = (planner.plan?.walkingSeconds ?? 0) / 3600;
  if (kind === "days") return { kind, days: walkingDays };
  if (kind === "time") return { kind, hours: Math.round((hours / walkingDays) * 2) / 2 || 5 };
  return { kind, km: Math.round(distanceKm / walkingDays) || 20 };
}

function PaceControl({ planner, inputs, units }: { planner: TripPlanner; inputs: TripInputs; units: DistanceUnits }) {
  const { pace } = inputs;
  const amountLabel = { days: "Days", distance: `${DISTANCE_UNITS[units].abbreviation} a day`, time: "Hours a day" }[
    pace.kind
  ];
  return (
    <div className="space-y-2">
      <Segmented
        legend="Plan by"
        name="pace-kind"
        options={PACE_KINDS}
        selected={pace.kind}
        labelFor={(kind) => ({ days: "Number of days", distance: "Distance a day", time: "Time a day" })[kind]}
        onChange={(kind) => planner.setPace(equivalentPace(kind, planner))}
      />
      <label className="block">
        <span className="text-sm font-medium text-stone-800">{amountLabel}</span>
        <input
          key={`${pace.kind}-${units}`}
          type="number"
          inputMode="decimal"
          min={pace.kind === "days" ? 1 : 0.5}
          step={pace.kind === "days" ? 1 : 0.5}
          defaultValue={paceAmount(pace, units)}
          onChange={(event) => {
            const amount = Number(event.target.value);
            if (Number.isFinite(amount) && amount > 0) planner.setPace(paceFrom(pace.kind, amount, units));
          }}
          className={inputClassName}
        />
      </label>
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
  planner,
  inputs,
  units,
  pointedKm,
}: {
  route: RouteDetail;
  planner: TripPlanner;
  inputs: TripInputs;
  units: DistanceUnits;
  pointedKm: number | null;
}) {
  const routeEndKm = Math.max(route.distanceM / 1000, inputs.toKm);
  const stages = stageStarts(route);
  const stageEnds = stages.map((stage, index) => ({ name: stage.name, km: stages[index + 1]?.km ?? routeEndKm }));
  const kmLabel = (km: number) => formatDistance(km * 1000, units);

  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium text-stone-800">Which stretch</legend>
      <p className="text-sm text-stone-700">
        {`From ${kmLabel(inputs.fromKm)} to ${kmLabel(inputs.toKm)} along the route (${kmLabel(inputs.toKm - inputs.fromKm)})`}
      </p>
      {stages.length > 0 && (
        <div className="grid grid-cols-2 gap-2">
          <label>
            <span className="text-sm text-stone-800">Start at</span>
            <select
              className={inputClassName}
              value={stages.find((stage) => Math.abs(stage.km - inputs.fromKm) < 0.05)?.km ?? ""}
              onChange={(event) => planner.setStretch(Number(event.target.value), inputs.toKm)}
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
              value={stageEnds.find((stage) => Math.abs(stage.km - inputs.toKm) < 0.05)?.km ?? ""}
              onChange={(event) => planner.setStretch(inputs.fromKm, Number(event.target.value))}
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
          onClick={() => pointedKm !== null && planner.setStretch(pointedKm, inputs.toKm)}
          className="min-h-11 rounded-lg border border-stone-300 px-3 text-sm font-semibold text-stone-800 hover:bg-stone-100 disabled:opacity-50"
        >
          {pointedKm === null ? "Start here" : `Start at ${kmLabel(pointedKm)}`}
        </button>
        <button
          type="button"
          disabled={pointedKm === null}
          onClick={() => pointedKm !== null && planner.setStretch(inputs.fromKm, pointedKm)}
          className="min-h-11 rounded-lg border border-stone-300 px-3 text-sm font-semibold text-stone-800 hover:bg-stone-100 disabled:opacity-50"
        >
          {pointedKm === null ? "Finish here" : `Finish at ${kmLabel(pointedKm)}`}
        </button>
        <button
          type="button"
          onClick={() => planner.setStretch(0, routeEndKm)}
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

function RulesControl({ planner, inputs, units }: { planner: TripPlanner; inputs: TripInputs; units: DistanceUnits }) {
  const { rules } = inputs;
  return (
    <div className="space-y-3">
      <Segmented
        legend="Prefer to sleep"
        name="overnight-preference"
        options={["any", "campsites", "indoor"] as const}
        selected={rules.preference}
        labelFor={(preference) => PREFERENCE_LABELS[preference]}
        onChange={(preference) => planner.setRules({ ...rules, preference })}
      />
      <Segmented
        legend="Indoors at least every"
        name="indoor-every"
        options={INDOOR_EVERY_CHOICES}
        selected={rules.indoorEveryNthNight}
        labelFor={(nights) => (nights === null ? "No need" : `${nights} nights`)}
        onChange={(nights) => planner.setRules({ ...rules, indoorEveryNthNight: nights })}
      />
      <Segmented
        legend="Sleep no further from the route than"
        name="overnight-distance"
        options={OVERNIGHT_DISTANCE_CHOICES_M}
        selected={rules.maxOffRouteM}
        labelFor={(metres) => formatRoundDistance(metres, units)}
        onChange={(maxOffRouteM) => planner.setRules({ ...rules, maxOffRouteM })}
      />
    </div>
  );
}

/** How the trip is planned: its pace, direction, stretch of the route and rules for the nights. */
export function PlanControls({
  route,
  planner,
  pointedKm,
}: {
  route: RouteDetail;
  planner: TripPlanner;
  /** A point on the route someone is pointing at on the profile or map, to start or finish there. */
  pointedKm: number | null;
}) {
  const [units] = useDistanceUnits();
  const { inputs } = planner;
  if (!inputs) return <p className="text-sm text-stone-700">Loading the route…</p>;

  return (
    <section aria-label="Trip settings" className="space-y-4 print:hidden">
      <PaceControl planner={planner} inputs={inputs} units={units} />
      <Segmented
        legend="Direction"
        name="direction"
        options={["forward", "reverse"] as const}
        selected={inputs.direction}
        labelFor={(direction) => (direction === "forward" ? "Official direction" : "Reverse")}
        onChange={planner.setDirection}
      />
      <StretchControl route={route} planner={planner} inputs={inputs} units={units} pointedKm={pointedKm} />
      <RulesControl planner={planner} inputs={inputs} units={units} />
    </section>
  );
}
