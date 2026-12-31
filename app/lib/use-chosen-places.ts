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

function useChosen(countries: readonly string[], chosenCategories: readonly PlaceCategory[]): ChosenPlaces {
  const [{ placesRadiusM }] = useSettings();
  const shownCategories = useMemo(
    () => new Set(placeCategoriesAlong(countries, chosenCategories)),
    [countries, chosenCategories],
  );
  return { chosenCategories, shownCategories, radiusM: placesRadiusM };
}

/** The places chosen in settings to show along a route through `countries`, on its page. */
export function useChosenPlaces(countries: readonly string[]): ChosenPlaces {
  const [{ placeCategories }] = useSettings();
  return useChosen(countries, placeCategories);
}

/** The places chosen in settings to show near each night of a trip along a route through `countries`. */
export function useChosenNightPlaces(countries: readonly string[]): ChosenPlaces {
  const [{ nightPlaceCategories }] = useSettings();
  return useChosen(countries, nightPlaceCategories);
}
