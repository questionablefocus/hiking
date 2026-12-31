import { useDistanceUnits } from "~/lib/distance-units";
import { useSettings } from "~/lib/use-settings";

import { PlacesRadiusChoice } from "../PlaceKindChips";
import { PlaceKindsSetting } from "./PlaceKindsSetting";

/** The kinds of place shown along routes, on their maps and listed on their pages, and how far from the route. */
export function PlacesSetting() {
  const [{ placesRadiusM }, changeSettings] = useSettings();
  const [units] = useDistanceUnits();

  return (
    <section aria-labelledby="places-setting" className="space-y-3">
      <h3 id="places-setting" className="text-lg font-semibold text-stone-900">
        Places along routes
      </h3>
      <p className="text-sm text-stone-700">
        Shown on a route&apos;s map and listed on its page. Trail shelters and post offices are only along the US long
        trails; shops and post offices are shown up to 20 km away.
      </p>
      <PlaceKindsSetting setting="placeCategories" />
      <PlacesRadiusChoice
        radiusM={placesRadiusM}
        onChange={(radiusM) => changeSettings({ placesRadiusM: radiusM })}
        units={units}
      />
    </section>
  );
}
