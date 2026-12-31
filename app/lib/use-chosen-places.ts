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

/** The places chosen in settings, for a route through `countries`: shared by the route page and the planner. */
export function useChosenPlaces(countries: readonly string[]): ChosenPlaces {
  const [{ placeCategories, placesRadiusM }] = useSettings();
  const shownCategories = useMemo(
    () => new Set(placeCategoriesAlong(countries, placeCategories)),
    [countries, placeCategories],
  );
  return { chosenCategories: placeCategories, shownCategories, radiusM: placesRadiusM };
}
