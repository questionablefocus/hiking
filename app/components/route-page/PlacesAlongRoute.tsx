import { useEffect, useRef, useState } from "react";

import { type DistanceUnits, DISTANCE_UNITS, useDistanceUnits } from "~/lib/distance-units";
import { distanceInUnits, formatRoundDistance, formatShortDistance } from "~/lib/format";
import { PLACE_CATEGORY_COLOURS, PLACE_CATEGORY_LABELS, type PlaceAlongRoute, PLACES_TO_STAY } from "~/lib/place-data";
import {
  PLACES_RADIUS_CHOICES_M,
  type PlacesAlongRoute as PlacesState,
  type PlaceToStay,
} from "~/lib/use-places-along-route";

const PLACES_SHOWN_AT_FIRST = 100;
const MORE_PLACES_PER_PRESS = 100;

const PLACE_TO_STAY_CHIP_LABELS: Record<PlaceToStay, string> = {
  campsite: "Campsites",
  bothy: "Bothies",
  hut: "Huts",
  hostel: "Hostels",
  guesthouse: "B&Bs",
  hotel: "Hotels",
};

/** Web links come from OSM tags, which are free text, so only http and https are linked. */
function isWebLink(url: string | null): url is string {
  return url !== null && /^https?:\/\//i.test(url);
}

const chipClassName =
  "inline-flex min-h-11 items-center gap-2 rounded-full border px-3 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-accent-600 aria-pressed:border-accent-700 aria-pressed:bg-accent-700 aria-pressed:text-white border-stone-300 bg-white text-stone-700 hover:bg-stone-100 aria-pressed:hover:bg-accent-800";

function CategoryDot({ colour }: { colour: string }) {
  return (
    <span
      aria-hidden="true"
      className="h-3 w-3 shrink-0 rounded-full border border-white"
      style={{ background: colour }}
    />
  );
}

function PlaceFilters({ state, units }: { state: PlacesState; units: DistanceUnits }) {
  return (
    <div className="space-y-3">
      <fieldset>
        <legend className="text-sm font-medium text-stone-800">Places to stay</legend>
        <div className="mt-1 flex flex-wrap gap-2">
          {PLACES_TO_STAY.map((category) => (
            <button
              key={category}
              type="button"
              aria-pressed={state.shownPlacesToStay.has(category)}
              onClick={() => state.togglePlaceToStay(category)}
              className={chipClassName}
            >
              <CategoryDot colour={PLACE_CATEGORY_COLOURS[category]} />
              {PLACE_TO_STAY_CHIP_LABELS[category]}
            </button>
          ))}
        </div>
      </fieldset>
      <button
        type="button"
        aria-pressed={state.showsUsefulStops}
        onClick={() => state.setShowsUsefulStops(!state.showsUsefulStops)}
        className={chipClassName}
      >
        Useful stops: water, shops, pubs, cafés, stations
      </button>
      <fieldset>
        <legend className="text-sm font-medium text-stone-800">Within</legend>
        <div className="mt-1 flex rounded-lg border border-stone-300 p-0.5">
          {PLACES_RADIUS_CHOICES_M.map((radiusM) => (
            <label
              key={radiusM}
              className="flex min-h-11 flex-1 cursor-pointer items-center justify-center rounded-md text-sm font-semibold text-stone-700 hover:bg-stone-100 has-checked:bg-accent-700 has-checked:text-white has-focus-visible:outline-2 has-focus-visible:outline-accent-600"
            >
              <input
                type="radio"
                name="places-radius"
                value={radiusM}
                checked={state.radiusM === radiusM}
                onChange={() => state.setRadiusM(radiusM)}
                className="sr-only"
              />
              {formatRoundDistance(radiusM, units)}
            </label>
          ))}
        </div>
      </fieldset>
    </div>
  );
}

function kmMark(place: PlaceAlongRoute, units: DistanceUnits): string {
  const along = distanceInUnits(place.kmAlongRoute * 1000, units).toFixed(1);
  return `${DISTANCE_UNITS[units].abbreviation} ${along}`;
}

function PlaceListItem({
  place,
  units,
  isSelected,
  onSelect,
}: {
  place: PlaceAlongRoute;
  units: DistanceUnits;
  isSelected: boolean;
  onSelect: () => void;
}) {
  const itemRef = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (isSelected) itemRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [isSelected]);
  const categoryLabel = PLACE_CATEGORY_LABELS[place.category];

  return (
    <li ref={itemRef} data-place-id={place.id} className={`px-4 py-2 ${isSelected ? "bg-accent-600/10" : ""}`}>
      <button
        type="button"
        aria-pressed={isSelected}
        onClick={onSelect}
        className="flex w-full items-start gap-3 text-left focus-visible:outline-2 focus-visible:outline-accent-600"
      >
        <span className="w-20 shrink-0 pt-0.5 text-sm font-semibold whitespace-nowrap text-stone-900 tabular-nums">
          {kmMark(place, units)}
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2 font-semibold text-stone-900">
            <CategoryDot colour={PLACE_CATEGORY_COLOURS[place.category]} />
            {place.name ?? categoryLabel}
          </span>
          <span className="block text-sm text-stone-700">
            {`${categoryLabel} · ${formatShortDistance(place.distanceOffRouteM, units)} off the route`}
          </span>
        </span>
      </button>
      <a
        href={isWebLink(place.website) ? place.website : place.osmUrl}
        target="_blank"
        rel="noreferrer"
        className="ml-23 text-sm font-medium text-accent-700 underline underline-offset-2 hover:text-accent-800"
      >
        {isWebLink(place.website) ? "Website" : "View on OpenStreetMap"}
      </a>
    </li>
  );
}

function PlacesList({
  places,
  units,
  selectedPlaceId,
  onSelectPlace,
}: {
  places: PlaceAlongRoute[];
  units: DistanceUnits;
  selectedPlaceId: string | null;
  onSelectPlace: (placeId: string) => void;
}) {
  const [shownCount, setShownCount] = useState(PLACES_SHOWN_AT_FIRST);
  // A place picked on the map is always in the list, however far down it is.
  const selectedIndex = places.findIndex((place) => place.id === selectedPlaceId);
  const visibleCount = Math.max(shownCount, selectedIndex + 1);

  return (
    <>
      <ul aria-label="Places along the route" className="-mx-4 divide-y divide-stone-200">
        {places.slice(0, visibleCount).map((place) => (
          <PlaceListItem
            key={place.id}
            place={place}
            units={units}
            isSelected={place.id === selectedPlaceId}
            onSelect={() => onSelectPlace(place.id)}
          />
        ))}
      </ul>
      {places.length > visibleCount && (
        <button
          type="button"
          onClick={() => setShownCount(visibleCount + MORE_PLACES_PER_PRESS)}
          className="min-h-11 w-full rounded-lg border border-stone-300 text-sm font-semibold text-stone-800 hover:bg-stone-100"
        >
          {`Show more (${places.length - visibleCount} not shown)`}
        </button>
      )}
    </>
  );
}

function placesSummary(state: PlacesState, units: DistanceUnits): string {
  const within = `within ${formatRoundDistance(state.radiusM, units)} of the route`;
  if (state.places === null) return "Finding places along the route…";
  const count = state.places.length;
  if (count === 0) return `Nothing ${within}. Try a wider distance or other kinds of place.`;
  return `${count} ${count === 1 ? "place" : "places"} ${within}, in the order you reach them`;
}

/**
 * Places to stay (and, if wanted, useful stops) near the route, listed by how far along the route they are.
 * Picking one in the list marks it on the map, and picking a marker highlights it here.
 */
export function PlacesAlongRouteSection({
  state,
  selectedPlaceId,
  onSelectPlace,
}: {
  state: PlacesState;
  selectedPlaceId: string | null;
  onSelectPlace: (placeId: string) => void;
}) {
  const [units] = useDistanceUnits();

  return (
    <section aria-label="Places along the route" className="space-y-3">
      <h3 className="font-semibold text-stone-900">Places along the route</h3>
      <PlaceFilters state={state} units={units} />
      <output aria-live="polite" className={`block text-sm text-stone-700 ${state.isLoading ? "opacity-60" : ""}`}>
        {placesSummary(state, units)}
      </output>
      {state.places && state.places.length > 0 && (
        <PlacesList
          places={state.places}
          units={units}
          selectedPlaceId={selectedPlaceId}
          onSelectPlace={onSelectPlace}
        />
      )}
      <p className="text-xs text-stone-600">
        Places from OpenStreetMap. Only about a third have a website; the rest link to their OpenStreetMap entry.
      </p>
    </section>
  );
}
