import {
  AttributionControl,
  type FitBoundsOptions,
  Map as MapLibreMap,
  NavigationControl,
  ScaleControl,
  setWorkerUrl,
} from "maplibre-gl";
import maplibreWorkerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";

import type { BoundingBox } from "./route-data";

// Browser-only (.client): React Router leaves this module, and MapLibre with it, out of the Worker bundle.

/** OpenFreeMap: free hosted OpenStreetMap vector tiles, no API key. The style carries its own OSM attribution. */
const BASEMAP_STYLE_URL = "https://tiles.openfreemap.org/styles/liberty";
const GREAT_BRITAIN_VIEW = { center: [-3.2, 54.6] as [number, number], zoom: 4.8 };

export interface HikingMap {
  map: MapLibreMap;
  scaleControl: ScaleControl;
}

const SMALL_SCREEN_QUERY = "(width < 48rem)";
/** On small screens the bottom sheet covers the lower part of the map; route pages open it half way. */
const SHARE_OF_MAP_UNDER_OPEN_SHEET = 0.5;

/** Padding that keeps a route clear of the map's edges, its credits and, on small screens, the bottom sheet. */
export function routeFitOptions(container: HTMLElement): FitBoundsOptions {
  const isSmallScreen = window.matchMedia(SMALL_SCREEN_QUERY).matches;
  return {
    padding: isSmallScreen
      ? { top: 56, right: 24, left: 24, bottom: container.clientHeight * SHARE_OF_MAP_UNDER_OPEN_SHEET + 24 }
      : 48,
    animate: false,
  };
}

/** A map of Great Britain, or of `bounds` if given. */
export function createHikingMap(container: HTMLElement, bounds?: BoundingBox): HikingMap {
  setWorkerUrl(maplibreWorkerUrl);
  const view = bounds ? { bounds, fitBoundsOptions: routeFitOptions(container) } : GREAT_BRITAIN_VIEW;
  const map = new MapLibreMap({
    container,
    style: BASEMAP_STYLE_URL,
    ...view,
    attributionControl: false,
  });
  const scaleControl = new ScaleControl();
  map.addControl(new AttributionControl({ compact: false }), "bottom-right");
  map.addControl(new NavigationControl({ showCompass: false }), "top-right");
  map.addControl(scaleControl, "bottom-left");
  return { map, scaleControl };
}
