import { useDistanceUnits } from "~/lib/distance-units";
import type { PlaceCategory } from "~/lib/place-data";
import { useSettings } from "~/lib/use-settings";

import { ALL_PLACE_KIND_GROUPS, PlaceKindChips } from "../PlaceKindChips";

/** The kinds of place shown along routes, on their maps and listed on their pages, and how far from the route. */
export function PlacesSetting() {
  const [{ placeCategories, placesRadiusM }, changeSettings] = useSettings();
  const [units] = useDistanceUnits();
  const shownCategories = new Set(placeCategories);

  function toggle(category: PlaceCategory) {
    const next = shownCategories.has(category)
      ? placeCategories.filter((shown) => shown !== category)
      : [...placeCategories, category];
    changeSettings({ placeCategories: next });
  }

  return (
    <section aria-labelledby="places-setting" className="space-y-2">
      <h3 id="places-setting" className="text-lg font-semibold text-stone-900">
        Places along routes
      </h3>
      <p className="text-sm text-stone-700">
        Shown on a route&apos;s map and listed on its page. Shelters and post offices are only along the US long trails;
        shops and post offices are shown up to 20 km away.
      </p>
      <PlaceKindChips
        shownCategories={shownCategories}
        onToggle={toggle}
        radiusM={placesRadiusM}
        onRadiusChange={(radiusM) => changeSettings({ placesRadiusM: radiusM })}
        units={units}
        groups={ALL_PLACE_KIND_GROUPS}
      />
    </section>
  );
}
