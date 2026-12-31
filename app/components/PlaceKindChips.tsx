import type { DistanceUnits } from "~/lib/distance-unit-definitions";
import { formatRoundDistance } from "~/lib/format";
import {
  PLACE_CATEGORY_COLOURS,
  PLACE_KIND_PLURALS,
  type PlaceCategory,
  type PlaceKindGroup,
  PLACES_RADIUS_CHOICES_M,
  type PlacesRadiusM,
} from "~/lib/place-data";

import { FOCUS_RING_CLASS_NAME } from "./button-styles";
import { SegmentedControl } from "./SegmentedControl";

const chipClassName = `inline-flex min-h-11 items-center gap-2 rounded-full border px-3 text-sm font-semibold transition-colors ${FOCUS_RING_CLASS_NAME} aria-pressed:border-accent-700 aria-pressed:bg-accent-700 aria-pressed:text-white border-stone-300 bg-white text-stone-700 hover:bg-stone-100 aria-pressed:hover:bg-accent-800`;

export function CategoryDot({ colour }: { colour: string }) {
  return (
    <span
      aria-hidden="true"
      className="h-3 w-3 shrink-0 rounded-full border border-white"
      style={{ background: colour }}
    />
  );
}

/** The kinds of place someone can switch on (all off to start with: PLAN A3.1). Chips are 44 px tall for thumbs. */
export function PlaceKindChips({
  shownCategories,
  onToggle,
  groups,
}: {
  shownCategories: ReadonlySet<PlaceCategory>;
  onToggle: (category: PlaceCategory) => void;
  /** Which kinds of place to offer, grouped (placeKindGroupsFor, or ALL_PLACE_KIND_GROUPS). */
  groups: readonly PlaceKindGroup[];
}) {
  return (
    <div className="space-y-3">
      {groups.map(({ legend, categories }) => (
        <fieldset key={legend}>
          <legend className="text-sm font-medium text-stone-800">{legend}</legend>
          <div className="mt-1 flex flex-wrap gap-2">
            {categories.map((category) => (
              <button
                key={category}
                type="button"
                aria-pressed={shownCategories.has(category)}
                onClick={() => onToggle(category)}
                className={chipClassName}
              >
                <CategoryDot colour={PLACE_CATEGORY_COLOURS[category]} />
                {PLACE_KIND_PLURALS[category]}
              </button>
            ))}
          </div>
        </fieldset>
      ))}
    </div>
  );
}

/** How far from the route to look for places: 1, 2 or 5 km (or their miles). */
export function PlacesRadiusChoice({
  radiusM,
  onChange,
  units,
}: {
  radiusM: number;
  onChange: (radiusM: PlacesRadiusM) => void;
  units: DistanceUnits;
}) {
  return (
    <SegmentedControl
      legend="Within"
      name="places-radius"
      options={PLACES_RADIUS_CHOICES_M.map((choiceM) => ({
        value: choiceM,
        label: formatRoundDistance(choiceM, units),
      }))}
      value={radiusM as PlacesRadiusM}
      onChange={onChange}
    />
  );
}
