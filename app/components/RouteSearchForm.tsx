import { useEffect, useEffectEvent, useRef, useState } from "react";
import { Form, useSearchParams } from "react-router";

import { DISTANCE_UNITS, type DistanceUnits, useDistanceUnits } from "~/lib/distance-units";
import { browseCriteriaFrom } from "~/lib/route-overview";
import { useDebouncedCallback } from "~/lib/use-debounced-callback";
import { useSearchParamUpdater } from "~/lib/use-search-param-updater";

import { FOCUS_RING_CLASS_NAME } from "./button-styles";
import { INPUT_CLASS_NAME } from "./form-styles";
import { SegmentedControl } from "./SegmentedControl";

const TYPING_PAUSE_MS = 300;
const LOOP_OPTIONS = [
  { value: "", label: "Any" },
  { value: "true", label: "Loop" },
  { value: "false", label: "Linear" },
] as const;
/** National covers international trails too (the E-paths and the like); regional is everything else. */
const NETWORK_OPTIONS = [
  { value: "", label: "All" },
  { value: "national", label: "National" },
  { value: "regional", label: "Regional" },
] as const;

/** A value from the query string (kilometres or metres), shown in the visitor's units, or "" if missing or invalid. */
function displayedValue(param: string | null, metresPerParamUnit: number, metresPerDisplayUnit: number): string {
  if (!param || param.trim() === "") return "";
  const parsed = Number(param);
  if (!Number.isFinite(parsed) || parsed < 0) return "";
  return String(Math.round(((parsed * metresPerParamUnit) / metresPerDisplayUnit) * 10) / 10);
}

/** A value typed in the visitor's units, converted for the query string, or null if it's blank or not a number. */
function paramValue(typed: string, metresPerDisplayUnit: number, metresPerParamUnit: number): string | null {
  const number = Number(typed);
  if (typed.trim() === "" || !Number.isFinite(number) || number < 0) return null;
  return String(Math.round(((number * metresPerDisplayUnit) / metresPerParamUnit) * 10) / 10);
}

/** Syncs an uncontrolled input to a URL-derived value unless the visitor is actively typing in it. */
function useSyncUncontrolledInput(ref: React.RefObject<HTMLInputElement | null>, value: string) {
  useEffect(() => {
    const input = ref.current;
    if (input && document.activeElement !== input && input.value !== value) input.value = value;
  }, [ref, value]);
}

function DistanceAndAscentFilters({
  units,
  onUpdateAfterTyping,
}: {
  units: DistanceUnits;
  onUpdateAfterTyping: (changes: Record<string, string | null>) => void;
}) {
  const [searchParams] = useSearchParams();
  const minKmRef = useRef<HTMLInputElement>(null);
  const maxKmRef = useRef<HTMLInputElement>(null);
  const maxAscentRef = useRef<HTMLInputElement>(null);
  const { abbreviation, metresPerUnit, heightAbbreviation, metresPerHeightUnit } = DISTANCE_UNITS[units];

  const minKmShown = displayedValue(searchParams.get("minKm"), 1000, metresPerUnit);
  const maxKmShown = displayedValue(searchParams.get("maxKm"), 1000, metresPerUnit);
  const maxAscentShown = displayedValue(searchParams.get("maxAscent"), 1, metresPerHeightUnit);
  useSyncUncontrolledInput(minKmRef, minKmShown);
  useSyncUncontrolledInput(maxKmRef, maxKmShown);
  useSyncUncontrolledInput(maxAscentRef, maxAscentShown);

  const distanceInput = (
    param: "minKm" | "maxKm",
    label: string,
    ref: React.RefObject<HTMLInputElement | null>,
    shown: string,
  ) => (
    <label className="flex-1">
      <span className="text-sm font-medium text-stone-800">{`${label} (${abbreviation})`}</span>
      <input
        ref={ref}
        type="number"
        inputMode="decimal"
        min="0"
        name={param}
        defaultValue={shown}
        onChange={(event) => onUpdateAfterTyping({ [param]: paramValue(event.target.value, metresPerUnit, 1000) })}
        className={INPUT_CLASS_NAME}
      />
    </label>
  );

  return (
    <>
      <div className="flex gap-3">
        {distanceInput("minKm", "Min distance", minKmRef, minKmShown)}
        {distanceInput("maxKm", "Max distance", maxKmRef, maxKmShown)}
      </div>
      <label className="block">
        <span className="text-sm font-medium text-stone-800">{`Max ascent (${heightAbbreviation})`}</span>
        <input
          ref={maxAscentRef}
          type="number"
          inputMode="numeric"
          min="0"
          name="maxAscent"
          defaultValue={maxAscentShown}
          onChange={(event) =>
            onUpdateAfterTyping({ maxAscent: paramValue(event.target.value, metresPerHeightUnit, 1) })
          }
          className={INPUT_CLASS_NAME}
        />
      </label>
    </>
  );
}

/** One choice from a few, kept in a query string parameter (none chosen: the first option, value ""). */
function SegmentedFilter({
  param,
  legend,
  options,
}: {
  param: string;
  legend: string;
  options: readonly { value: string; label: string }[];
}) {
  const [searchParams] = useSearchParams();
  const updateSearchParams = useSearchParamUpdater();
  const raw = searchParams.get(param) ?? "";
  const selected = options.some((option) => option.value === raw) ? raw : "";

  return (
    <SegmentedControl
      legend={legend}
      name={param}
      options={options}
      value={selected}
      onChange={(value) => updateSearchParams({ [param]: value })}
    />
  );
}

function activeFilterCountOf(searchParams: URLSearchParams): number {
  const { minDistanceM, maxDistanceM, maxAscentM, roundtrip, network } = browseCriteriaFrom(searchParams);
  return [minDistanceM, maxDistanceM, maxAscentM, roundtrip, network].filter((value) => value !== undefined).length;
}

/**
 * Route name search (decision Q14: names only) and the distance, ascent, network and loop filters. Everything lives in the
 * query string, so results can be shared and the form also works before the page's JavaScript has loaded.
 */
export function RouteSearchForm() {
  const [searchParams] = useSearchParams();
  const [units] = useDistanceUnits();
  const updateSearchParams = useSearchParamUpdater();
  const updateAfterTyping = useDebouncedCallback(updateSearchParams, TYPING_PAUSE_MS);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const activeFilterCount = activeFilterCountOf(searchParams);
  const [isFiltersOpen, setIsFiltersOpen] = useState(activeFilterCount > 0);
  const queryInUrl = searchParams.get("q") ?? "";
  useSyncUncontrolledInput(searchInputRef, queryInUrl);

  // Someone may type before the page's JavaScript has loaded; search for what they typed once it has.
  const searchForTextTypedBeforeHydration = useEffectEvent(() => {
    if (!searchInputRef.current) return;
    const typed = searchInputRef.current.value.trim();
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
          updateAfterTyping.cancel();
          const formData = new FormData(event.currentTarget);
          const { metresPerUnit, metresPerHeightUnit } = DISTANCE_UNITS[units];
          const field = (name: string) => {
            const value = formData.get(name);
            return typeof value === "string" ? value : "";
          };
          updateSearchParams({
            q: field("q").trim() || null,
            minKm: paramValue(field("minKm"), metresPerUnit, 1000),
            maxKm: paramValue(field("maxKm"), metresPerUnit, 1000),
            maxAscent: paramValue(field("maxAscent"), metresPerHeightUnit, 1),
          });
        }}
      >
        <label className="block">
          <span className="sr-only">Search routes by name</span>
          <input
            ref={searchInputRef}
            type="search"
            name="q"
            placeholder="Search routes by name"
            autoComplete="off"
            defaultValue={queryInUrl}
            onChange={(event) => updateAfterTyping({ q: event.target.value.trim() })}
            className={INPUT_CLASS_NAME}
          />
        </label>
        <details
          open={isFiltersOpen}
          onToggle={(event) => setIsFiltersOpen(event.currentTarget.open)}
          className="group"
        >
          <summary
            className={`flex min-h-11 cursor-pointer items-center rounded-md text-sm font-semibold text-accent-700 ${FOCUS_RING_CLASS_NAME}`}
          >
            {activeFilterCount > 0 ? `Filters (${activeFilterCount})` : "Filters"}
          </summary>
          <div className="space-y-3 pt-1">
            <DistanceAndAscentFilters key={units} units={units} onUpdateAfterTyping={updateAfterTyping} />
            <SegmentedFilter param="network" legend="Trails" options={NETWORK_OPTIONS} />
            <SegmentedFilter param="loop" legend="Route type" options={LOOP_OPTIONS} />
          </div>
        </details>
      </Form>
    </search>
  );
}
