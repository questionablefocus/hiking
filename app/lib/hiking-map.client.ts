import {
  AttributionControl,
  type FitBoundsOptions,
  Map as MapLibreMap,
  NavigationControl,
  ScaleControl,
  setWorkerUrl,
  type StyleSpecification,
} from "maplibre-gl";
import maplibreWorkerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";

import type { Basemap } from "./basemap";
import { OSM_ATTRIBUTION, SHORT_SOURCES_ATTRIBUTION, SOURCES_AND_LICENCES_ATTRIBUTION } from "./map-overlays.client";

/** The bottom-sheet layout of app.css, below Tailwind's `md`. */
const PHONE_LAYOUT_QUERY = "(width < 48rem)";
import type { BoundingBox } from "./route-data";

// Browser-only (.client): React Router leaves this module, and MapLibre with it, out of the Worker bundle.

/** OpenFreeMap: free hosted OpenStreetMap vector tiles, no API key. The style carries its own OSM attribution. */
const OPENFREEMAP_STYLE_URL = "https://tiles.openfreemap.org/styles/liberty";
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

/** The basemap's style. Protomaps' is built here, so its code loads only for those who see it. */
async function basemapStyle(basemap: Basemap): Promise<StyleSpecification | string> {
  if (basemap === "openfreemap") return OPENFREEMAP_STYLE_URL;
  const { protomapsStyle } = await import("./protomaps-style.client");
  return protomapsStyle(window.location.origin);
}

/** A map of Great Britain, or of `bounds` if given. */
export async function createHikingMap(
  container: HTMLElement,
  basemap: Basemap,
  bounds?: BoundingBox,
): Promise<HikingMap> {
  setWorkerUrl(maplibreWorkerUrl);
  const view = bounds ? { bounds, fitBoundsOptions: routeFitOptions(container) } : GREAT_BRITAIN_VIEW;
  const map = new MapLibreMap({
    container,
    style: await basemapStyle(basemap),
    ...view,
    attributionControl: false,
  });
  const scaleControl = new ScaleControl();
  // Every credit stays on the map's face, always (PLAN 1.12); a phone's map gets the short "Sources" link (app.css).
  const sourcesLink = window.matchMedia(PHONE_LAYOUT_QUERY).matches
    ? SHORT_SOURCES_ATTRIBUTION
    : SOURCES_AND_LICENCES_ATTRIBUTION;
  map.addControl(
    new AttributionControl({ compact: false, customAttribution: [OSM_ATTRIBUTION, sourcesLink] }),
    "bottom-right",
  );
  map.addControl(new NavigationControl({ showCompass: false }), "top-right");
  map.addControl(scaleControl, "bottom-left");
  return { map, scaleControl };
}
