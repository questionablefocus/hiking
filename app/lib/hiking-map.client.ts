import { AttributionControl, Map as MapLibreMap, NavigationControl, ScaleControl, setWorkerUrl } from "maplibre-gl";
import maplibreWorkerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";

// Browser-only (.client): React Router leaves this module, and MapLibre with it, out of the Worker bundle.

/** OpenFreeMap: free hosted OpenStreetMap vector tiles, no API key. The style carries its own OSM attribution. */
const BASEMAP_STYLE_URL = "https://tiles.openfreemap.org/styles/liberty";
const GREAT_BRITAIN_VIEW = { center: [-3.2, 54.6] as [number, number], zoom: 4.8 };

/** Below Tailwind's `md` breakpoint the route panel is a bottom sheet that can cover the bottom of the map. */
const BOTTOM_SHEET_LAYOUT_QUERY = "(width < 48rem)";

interface RepositionableControls {
  attribution: AttributionControl;
  navigation: NavigationControl;
}

export interface HikingMap {
  map: MapLibreMap;
  scaleControl: ScaleControl;
  remove: () => void;
}

/**
 * Data credits must stay visible without interaction, so with a bottom sheet the attribution sits at the top
 * of the map. Touch devices zoom by pinching, so the zoom buttons are left out there to make room.
 */
function placeControlsForLayout(map: MapLibreMap, controls: RepositionableControls, hasBottomSheet: boolean) {
  for (const control of Object.values(controls)) {
    if (map.hasControl(control)) map.removeControl(control);
  }
  if (hasBottomSheet) {
    map.addControl(controls.attribution, "top-right");
  } else {
    map.addControl(controls.navigation, "top-right");
    map.addControl(controls.attribution, "bottom-right");
  }
}

export function createHikingMap(container: HTMLElement): HikingMap {
  setWorkerUrl(maplibreWorkerUrl);
  const map = new MapLibreMap({
    container,
    style: BASEMAP_STYLE_URL,
    ...GREAT_BRITAIN_VIEW,
    attributionControl: false,
  });
  const scaleControl = new ScaleControl();
  map.addControl(scaleControl, "bottom-left");

  const controls = {
    attribution: new AttributionControl({ compact: false }),
    navigation: new NavigationControl({ showCompass: false }),
  };
  const bottomSheetLayout = window.matchMedia(BOTTOM_SHEET_LAYOUT_QUERY);
  const placeControlsForCurrentLayout = () => placeControlsForLayout(map, controls, bottomSheetLayout.matches);
  placeControlsForCurrentLayout();
  bottomSheetLayout.addEventListener("change", placeControlsForCurrentLayout);

  return {
    map,
    scaleControl,
    remove() {
      bottomSheetLayout.removeEventListener("change", placeControlsForCurrentLayout);
      map.remove();
    },
  };
}
