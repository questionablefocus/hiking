import { useEffect, useEffectEvent, useRef } from "react";
import { Form, useSearchParams } from "react-router";

import { DISTANCE_UNITS, type DistanceUnits, useDistanceUnits } from "~/lib/distance-units";
import { useDebouncedCallback } from "~/lib/use-debounced-callback";
import { useSearchParamUpdater } from "~/lib/use-search-param-updater";

const TYPING_PAUSE_MS = 300;
const LOOP_OPTIONS = [
  { value: "", label: "Any" },
  { value: "true", label: "Loop" },
  { value: "false", label: "Linear" },
];

const inputClassName =
  "min-h-11 w-full rounded-lg border border-stone-400 bg-white px-3 text-base text-stone-900 placeholder:text-stone-500 focus:border-accent-700 focus:outline-2 focus:outline-accent-600";

/** A value from the query string (kilometres or metres), shown in the visitor's units, or "" if it isn't set. */
function displayedValue(param: string | null, metresPerParamUnit: number, metresPerDisplayUnit: number): string {
  if (!param) return "";
  return String(Math.round(((Number(param) * metresPerParamUnit) / metresPerDisplayUnit) * 10) / 10);
}

/** A value typed in the visitor's units, converted for the query string, or null if it's blank or not a number. */
function paramValue(typed: string, metresPerDisplayUnit: number, metresPerParamUnit: number): string | null {
  const number = Number(typed);
  if (typed.trim() === "" || !Number.isFinite(number) || number < 0) return null;
  return String(Math.round(((number * metresPerDisplayUnit) / metresPerParamUnit) * 10) / 10);
}

function DistanceAndAscentFilters({ units }: { units: DistanceUnits }) {
  const [searchParams] = useSearchParams();
  const updateSearchParams = useSearchParamUpdater();
  const updateAfterTyping = useDebouncedCallback(updateSearchParams, TYPING_PAUSE_MS);
  const { abbreviation, metresPerUnit, heightAbbreviation, metresPerHeightUnit } = DISTANCE_UNITS[units];

  const distanceInput = (param: "minKm" | "maxKm", label: string) => (
    <label className="flex-1">
      <span className="text-sm font-medium text-stone-800">{`${label} (${abbreviation})`}</span>
      <input
        type="number"
        inputMode="decimal"
        min="0"
        name={param}
        defaultValue={displayedValue(searchParams.get(param), 1000, metresPerUnit)}
        onChange={(event) => updateAfterTyping({ [param]: paramValue(event.target.value, metresPerUnit, 1000) })}
        className={inputClassName}
      />
    </label>
  );

  return (
    <>
      <div className="flex gap-3">
        {distanceInput("minKm", "Min distance")}
        {distanceInput("maxKm", "Max distance")}
      </div>
      <label className="block">
        <span className="text-sm font-medium text-stone-800">{`Max ascent (${heightAbbreviation})`}</span>
        <input
          type="number"
          inputMode="numeric"
          min="0"
          name="maxAscent"
          defaultValue={displayedValue(searchParams.get("maxAscent"), 1, metresPerHeightUnit)}
          onChange={(event) => updateAfterTyping({ maxAscent: paramValue(event.target.value, metresPerHeightUnit, 1) })}
          className={inputClassName}
        />
      </label>
    </>
  );
}

function LoopFilter() {
  const [searchParams] = useSearchParams();
  const updateSearchParams = useSearchParamUpdater();
  const selected = searchParams.get("loop") ?? "";

  return (
    <fieldset>
      <legend className="text-sm font-medium text-stone-800">Route type</legend>
      <div className="mt-1 flex rounded-lg border border-stone-300 p-0.5">
        {LOOP_OPTIONS.map(({ value, label }) => (
          <label
            key={label}
            className="flex min-h-11 flex-1 cursor-pointer items-center justify-center rounded-md text-sm font-semibold text-stone-700 hover:bg-stone-100 has-checked:bg-accent-700 has-checked:text-white has-focus-visible:outline-2 has-focus-visible:outline-accent-600"
          >
            <input
              type="radio"
              name="loop"
              value={value}
              checked={selected === value}
              onChange={() => updateSearchParams({ loop: value })}
              className="sr-only"
            />
            {label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/**
 * Route name search (decision Q14: names only) and the distance, ascent and loop filters. Everything lives in the
 * query string, so results can be shared and the form also works before the page's JavaScript has loaded.
 */
export function RouteSearchForm() {
  const [searchParams] = useSearchParams();
  const [units] = useDistanceUnits();
  const updateSearchParams = useSearchParamUpdater();
  const searchAfterTyping = useDebouncedCallback(updateSearchParams, TYPING_PAUSE_MS);
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Someone may type before the page's JavaScript has loaded; search for what they typed once it has.
  const searchForTextTypedBeforeHydration = useEffectEvent(() => {
    const typed = searchInputRef.current?.value.trim() ?? "";
    if (typed !== (searchParams.get("q") ?? "")) updateSearchParams({ q: typed });
  });
  useEffect(() => searchForTextTypedBeforeHydration(), []);

  return (
    <search>
      <Form
        method="get"
        className="space-y-3 p-4"
        onSubmit={(event) => {
          event.preventDefault();
          const typed = new FormData(event.currentTarget).get("q");
          updateSearchParams({ q: typeof typed === "string" ? typed.trim() : null });
        }}
      >
        <label className="block">
          <span className="sr-only">Search routes by name</span>
          <input
            type="search"
            name="q"
            placeholder="Search routes by name"
            autoComplete="off"
            defaultValue={searchParams.get("q") ?? ""}
            onChange={(event) => searchAfterTyping({ q: event.target.value.trim() })}
            className={inputClassName}
          />
        </label>
        <details className="group">
          <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold text-accent-700">
            Filters
          </summary>
          <div className="space-y-3 pt-1">
            <DistanceAndAscentFilters key={units} units={units} />
            <LoopFilter />
          </div>
        </details>
      </Form>
    </search>
  );
}
