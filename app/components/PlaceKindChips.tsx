import type { DistanceUnits } from "~/lib/distance-unit-definitions";
import { formatRoundDistance } from "~/lib/format";
import {
  PLACE_CATEGORY_COLOURS,
  type PlaceCategory,
  PLACES_RADIUS_CHOICES_M,
  type PlacesRadiusM,
  PLACES_TO_STAY,
  USEFUL_STOPS,
} from "~/lib/place-data";

/** Each kind of place, plural, as a chip or a list names it. */
export const PLACE_KIND_PLURALS: Record<PlaceCategory, string> = {
  campsite: "Campsites",
  bothy: "Bothies and shelters",
  hut: "Mountain huts",
  hostel: "Hostels and albergues",
  guesthouse: "B&Bs",
  hotel: "Hotels",
  water: "Water",
  shop: "Shops",
  pub: "Pubs",
  cafe: "Cafés",
  station: "Stations",
  shelter: "Shelters",
  post_office: "Post offices",
};

export interface PlaceKindGroup {
  legend: string;
  categories: readonly PlaceCategory[];
}

const PLACE_KIND_GROUPS: PlaceKindGroup[] = [
  { legend: "Places to stay", categories: PLACES_TO_STAY },
  { legend: "Useful stops", categories: USEFUL_STOPS },
];

/**
 * Along the US long trails, shelters are places to stay too, and post offices useful stops (US_TRAIL_PLACES): every
 * kind of place there is.
 */
export const ALL_PLACE_KIND_GROUPS: PlaceKindGroup[] = [
  { legend: "Places to stay", categories: [...PLACES_TO_STAY, "shelter"] },
  { legend: "Useful stops", categories: [...USEFUL_STOPS, "post_office"] },
];

/** The kinds of place a route can have, by the countries it passes through. */
export function placeCategoriesFor(countries: readonly string[]): PlaceCategory[] {
  return placeKindGroupsFor(countries).flatMap((group) => group.categories);
}

/** The kinds of place a route can have, grouped, by the countries it passes through. */
export function placeKindGroupsFor(countries: readonly string[]): PlaceKindGroup[] {
  return countries.includes("us") ? ALL_PLACE_KIND_GROUPS : PLACE_KIND_GROUPS;
}

const chipClassName =
  "inline-flex min-h-11 items-center gap-2 rounded-full border px-3 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-accent-600 aria-pressed:border-accent-700 aria-pressed:bg-accent-700 aria-pressed:text-white border-stone-300 bg-white text-stone-700 hover:bg-stone-100 aria-pressed:hover:bg-accent-800";

export function CategoryDot({ colour }: { colour: string }) {
  return (
    <span
      aria-hidden="true"
      className="h-3 w-3 shrink-0 rounded-full border border-white"
      style={{ background: colour }}
    />
  );
}

/**
 * The kinds of place someone can switch on (all off to start with: PLAN A3.1), and how far from the route to look.
 * Chips are at least 44 px tall for thumbs.
 */
export function PlaceKindChips({
  shownCategories,
  onToggle,
  radiusM,
  onRadiusChange,
  units,
  groups = PLACE_KIND_GROUPS,
}: {
  shownCategories: ReadonlySet<PlaceCategory>;
  onToggle: (category: PlaceCategory) => void;
  radiusM: number;
  onRadiusChange: (radiusM: PlacesRadiusM) => void;
  units: DistanceUnits;
  /** Which kinds of place to offer, grouped (placeKindGroupsFor): the UK and Europe's unless given. */
  groups?: readonly PlaceKindGroup[];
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
      <fieldset>
        <legend className="text-sm font-medium text-stone-800">Within</legend>
        <div className="mt-1 flex rounded-lg border border-stone-300 p-0.5">
          {PLACES_RADIUS_CHOICES_M.map((choiceM) => (
            <label
              key={choiceM}
              className="flex min-h-11 flex-1 cursor-pointer items-center justify-center rounded-md text-sm font-semibold text-stone-700 hover:bg-stone-100 has-checked:bg-accent-700 has-checked:text-white has-focus-visible:outline-2 has-focus-visible:outline-accent-600"
            >
              <input
                type="radio"
                name="places-radius"
                value={choiceM}
                checked={radiusM === choiceM}
                onChange={() => onRadiusChange(choiceM)}
                className="sr-only"
              />
              {formatRoundDistance(choiceM, units)}
            </label>
          ))}
        </div>
      </fieldset>
    </div>
  );
}
