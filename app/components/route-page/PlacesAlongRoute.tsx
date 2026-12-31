import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";

import { type DistanceUnits, DISTANCE_UNITS, useDistanceUnits } from "~/lib/distance-units";
import { distanceInUnits, formatRoundDistance, formatShortDistance } from "~/lib/format";
import {
  isResupply,
  PLACE_CATEGORY_COLOURS,
  PLACE_KIND_PLURALS,
  PLACE_CATEGORY_LABELS,
  type PlaceAlongRoute,
  placeName,
  RESUPPLY_RADIUS_M,
} from "~/lib/place-data";
import type { PlacesStretch } from "~/lib/places-stretches";
import { routeSectionAttribute } from "~/lib/route-sections";
import type { PlacesAlongRoute as PlacesState } from "~/lib/use-places-along-route";
import { useKnowsChosenSettings } from "~/lib/use-settings";

import { FOCUS_RING_CLASS_NAME } from "../button-styles";
import { PlaceLink } from "../PlaceDetails";
import { CategoryDot } from "../PlaceKindChips";
import { TEXT_LINK_CLASS_NAME, TextLink } from "../TextLink";

/** The map shows every place; the list starts short, so the page doesn't grow long. */
const PLACES_SHOWN_AT_FIRST = 10;

/** "Campsites, Water · within 2 km": shops and post offices alone are looked for further (RESUPPLY_RADIUS_M). */
function shownPlacesLine(state: PlacesState, units: DistanceUnits): string {
  const shown = [...state.shownCategories];
  const radiusM = shown.every(isResupply) ? RESUPPLY_RADIUS_M : state.radiusM;
  const kinds = shown.map((category) => PLACE_KIND_PLURALS[category]).join(", ");
  return `${kinds} · within ${formatRoundDistance(radiusM, units)}`;
}

/**
 * What's shown, as chosen in settings, or a way to choose some. Signed out, the server can't know what this device
 * chose (the page is the same for everyone), so until the page has hydrated it says nothing rather than something
 * wrong; a signed-in person's page is rendered with their choice.
 */
function ChosenPlaces({ state, units }: { state: PlacesState; units: DistanceUnits }) {
  const knowsTheChoice = useKnowsChosenSettings();
  if (!knowsTheChoice) return <p className="text-sm">&nbsp;</p>;
  if (state.chosenCategories.length === 0) {
    return (
      <p className="text-sm text-stone-700">
        {"No places shown. "}
        <TextLink href="/settings">Choose places to stay and stops in settings</TextLink>
      </p>
    );
  }
  if (state.shownCategories.size === 0) {
    return <p className="text-sm text-stone-700">None of the kinds of place you chose are found along this route.</p>;
  }
  return <p className="text-sm text-stone-800">{shownPlacesLine(state, units)}</p>;
}

function kmMark(place: PlaceAlongRoute, units: DistanceUnits): string {
  const along = distanceInUnits(place.kmAlongRoute * 1000, units).toFixed(1);
  return `${DISTANCE_UNITS[units].markerName} ${along}`;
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
        className={`flex w-full items-start gap-3 text-left ${FOCUS_RING_CLASS_NAME}`}
      >
        <span className="w-20 shrink-0 pt-0.5 text-sm font-semibold whitespace-nowrap text-stone-900 tabular-nums">
          {kmMark(place, units)}
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2 font-semibold text-stone-900">
            <CategoryDot colour={PLACE_CATEGORY_COLOURS[place.category]} />
            {placeName(place, units)}
          </span>
          <span className="block text-sm text-stone-700">
            {`${categoryLabel} · ${formatShortDistance(place.distanceOffRouteM, units)} off the route`}
          </span>
        </span>
      </button>
      <PlaceLink website={place.website} osmUrl={place.osmUrl} className="ml-23" />
    </li>
  );
}

function PlacesList({
  label,
  places,
  resetKey,
  units,
  selectedPlaceId,
  onSelectPlace,
}: {
  label: string;
  places: PlaceAlongRoute[];
  resetKey: string;
  units: DistanceUnits;
  selectedPlaceId: string | null;
  onSelectPlace: (placeId: string) => void;
}) {
  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  const isShowingAll = expandedKey === resetKey;
  // A place picked on the map is always in the list, however far down it is.
  const selectedIndex = places.findIndex((place) => place.id === selectedPlaceId);
  const visibleCount = isShowingAll ? places.length : Math.max(PLACES_SHOWN_AT_FIRST, selectedIndex + 1);

  return (
    <>
      <ul aria-label={label} className="-mx-4 divide-y divide-stone-200">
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
          onClick={() => setExpandedKey(resetKey)}
          className={`min-h-11 w-full rounded-lg border border-stone-300 text-sm font-semibold text-stone-800 hover:bg-stone-100 ${FOCUS_RING_CLASS_NAME}`}
        >
          {`Show all (${places.length})`}
        </button>
      )}
    </>
  );
}

/** Places to stay and stops in the order you reach them; resupply (shops, post offices) nearest the trail first. */
function placesInLists(places: PlaceAlongRoute[]): { alongRoute: PlaceAlongRoute[]; resupply: PlaceAlongRoute[] } {
  return {
    alongRoute: places.filter((place) => !isResupply(place.category)),
    resupply: places
      .filter((place) => isResupply(place.category))
      .toSorted((a, b) => a.distanceOffRouteM - b.distanceOffRouteM),
  };
}

function countOf(count: number, noun: string): string {
  return `${count} ${count === 1 ? noun : `${noun}s`}`;
}

function placesSummary(state: PlacesState, units: DistanceUnits, stretch: PlacesStretch | null): string | null {
  const along = stretch ? `along ${stretch.label}` : "along the route";
  if (state.places === null) return null;
  if (state.isLoading && state.places.length === 0) return `Finding places ${along}…`;
  if (state.hasFailed && state.places.length === 0) {
    return `Couldn't load places ${along}. Please try again.`;
  }
  const where = `of the route${stretch ? ` ${along}` : ""}`;
  const within = `within ${formatRoundDistance(state.radiusM, units)} ${where}`;
  const resupplyWithin = `within ${formatRoundDistance(RESUPPLY_RADIUS_M, units)} ${where}`;
  const { alongRoute, resupply } = placesInLists(state.places);
  const wantsResupply = [...state.shownCategories].some(isResupply);
  const wantsOthers = [...state.shownCategories].some((category) => !isResupply(category));
  if (state.places.length === 0) {
    return `Nothing ${wantsOthers ? within : resupplyWithin}. Try ${wantsOthers ? "a wider distance or " : ""}other kinds of place.`;
  }
  const parts = [
    wantsOthers ? `${countOf(alongRoute.length, "place")} ${within}, in the order you reach them` : null,
    wantsResupply ? `${countOf(resupply.length, "place")} to stock up ${resupplyWithin}, nearest first` : null,
  ];
  const summary = parts.filter((part) => part !== null).join("; ");
  return state.hasFailed ? `${summary} (some places couldn't be loaded)` : summary;
}

/**
 * Which stretch of a very long route to see places along (placesStretchesOf): the US long trails are only looked up
 * a stretch at a time. Km marks in the list are along the chosen stage.
 */
function StretchChoice({
  stretches,
  stretch,
  onChange,
}: {
  stretches: readonly PlacesStretch[];
  stretch: PlacesStretch;
  onChange: (key: string) => void;
}) {
  return (
    <label className="block text-sm font-medium text-stone-800">
      Stretch
      <select
        value={stretch.key}
        onChange={(event) => onChange(event.target.value)}
        className="mt-1 block min-h-11 w-full rounded-lg border border-stone-300 bg-white px-3 text-base"
      >
        {stretches.map(({ key, label }) => (
          <option key={key} value={key}>
            {label}
          </option>
        ))}
      </select>
    </label>
  );
}

function PlacesLists({
  places,
  resetKey,
  units,
  selectedPlaceId,
  onSelectPlace,
}: {
  places: PlaceAlongRoute[];
  resetKey: string;
  units: DistanceUnits;
  selectedPlaceId: string | null;
  onSelectPlace: (placeId: string) => void;
}) {
  const { alongRoute, resupply } = placesInLists(places);
  const listProps = { resetKey, units, selectedPlaceId, onSelectPlace };
  return (
    <>
      {alongRoute.length > 0 && <PlacesList label="Places along the route" places={alongRoute} {...listProps} />}
      {resupply.length > 0 && (
        <>
          <h4 className="text-sm font-semibold text-stone-900">To stock up, nearest the trail first</h4>
          <PlacesList label="Shops and post offices" places={resupply} {...listProps} />
        </>
      )}
    </>
  );
}

/**
 * Places near the route, of the kinds chosen in settings (none to start with, so opening a route looks nothing up),
 * listed by how far along the route they are. Picking one in the list marks it on the map, and the other way round.
 */
export function PlacesAlongRouteSection({
  state,
  stretches,
  stretch,
  onStretchChange,
  selectedPlaceId,
  onSelectPlace,
}: {
  state: PlacesState;
  /** For a route too long to look up whole, its stretches and the one chosen; otherwise null. */
  stretches: readonly PlacesStretch[] | null;
  stretch: PlacesStretch | null;
  onStretchChange: (key: string) => void;
  selectedPlaceId: string | null;
  onSelectPlace: (placeId: string) => void;
}) {
  const [units] = useDistanceUnits();
  const listResetKey = `${stretch?.key ?? ""}:${state.radiusM}:${[...state.shownCategories].toSorted().join(",")}`;

  return (
    <section aria-label="Places along the route" {...routeSectionAttribute("places")} className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <h3 className="font-semibold text-stone-900">Places along the route</h3>
        {state.chosenCategories.length > 0 && (
          <Link
            to="/settings"
            aria-label="Change the places shown"
            className={`flex min-h-11 items-center rounded-md text-sm ${TEXT_LINK_CLASS_NAME} ${FOCUS_RING_CLASS_NAME}`}
          >
            Change
          </Link>
        )}
      </div>
      <ChosenPlaces state={state} units={units} />
      {stretches && stretch && state.places !== null && (
        <StretchChoice stretches={stretches} stretch={stretch} onChange={onStretchChange} />
      )}
      <output
        aria-live="polite"
        className={`block text-sm ${state.hasFailed ? "text-red-700" : "text-stone-700"} ${state.isLoading ? "opacity-60" : ""}`}
      >
        {placesSummary(state, units, stretch)}
      </output>
      {state.hasFailed && (
        <button
          type="button"
          onClick={state.retry}
          className={`min-h-11 rounded-lg border border-stone-300 px-3 text-sm font-semibold text-stone-800 hover:bg-stone-100 ${FOCUS_RING_CLASS_NAME}`}
        >
          Try again
        </button>
      )}
      {state.places && (
        <>
          <PlacesLists
            places={state.places}
            resetKey={listResetKey}
            units={units}
            selectedPlaceId={selectedPlaceId}
            onSelectPlace={onSelectPlace}
          />
          <p className="text-xs text-stone-600">
            Places from OpenStreetMap. Only about a third have a website; the rest link to their OpenStreetMap entry.
          </p>
        </>
      )}
    </section>
  );
}
