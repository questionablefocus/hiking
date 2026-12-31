import { ALL_PLACE_KIND_GROUPS, PLACE_CATEGORIES, type PlaceCategory } from "~/lib/place-data";
import { useSettings } from "~/lib/use-settings";

import { PlaceKindChips } from "../PlaceKindChips";

/** The chips for one of the settings that's a list of kinds of place, offering every kind there is. */
export function PlaceKindsSetting({ setting }: { setting: "placeCategories" | "nightPlaceCategories" }) {
  const [settings, changeSettings] = useSettings();
  const shownCategories = new Set(settings[setting]);

  function toggle(category: PlaceCategory) {
    const isShown = (kind: PlaceCategory) =>
      kind === category ? !shownCategories.has(kind) : shownCategories.has(kind);
    // In the usual order, as they're read back.
    changeSettings({ [setting]: PLACE_CATEGORIES.filter(isShown) });
  }

  return <PlaceKindChips shownCategories={shownCategories} onToggle={toggle} groups={ALL_PLACE_KIND_GROUPS} />;
}
