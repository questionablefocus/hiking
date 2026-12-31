import { useMemo } from "react";

import { type PlaceCategory, placeCategoriesAlong, type PlacesRadiusM } from "./place-data";
import { useSettings } from "./use-settings";

export interface ChosenPlaces {
  /** The kinds of place chosen in settings, whether or not this route can have them. */
  chosenCategories: readonly PlaceCategory[];
  /** Those this route can have (no trail shelters or post offices off the US trails): the ones to look up. */
  shownCategories: ReadonlySet<PlaceCategory>;
  /** How far from the route to look. */
  radiusM: PlacesRadiusM;
}

/** The places chosen in settings, for a route through `countries`: none if its page's places are switched off. */
export function useChosenPlaces(countries: readonly string[]): ChosenPlaces {
  const [{ placeCategories, placesRadiusM, hiddenRouteSections }] = useSettings();
  // The route page's places switched off (settings) means none: not listed, not looked up, not on the map.
  const isSwitchedOff = hiddenRouteSections.includes("places");
  const shownCategories = useMemo(
    () => new Set(isSwitchedOff ? [] : placeCategoriesAlong(countries, placeCategories)),
    [countries, placeCategories, isSwitchedOff],
  );
  return { chosenCategories: placeCategories, shownCategories, radiusM: placesRadiusM };
}
