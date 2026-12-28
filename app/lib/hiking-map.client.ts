import { AttributionControl, Map as MapLibreMap, NavigationControl, ScaleControl, setWorkerUrl } from "maplibre-gl";
import maplibreWorkerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";

// Browser-only (.client): React Router leaves this module, and MapLibre with it, out of the Worker bundle.

/** OpenFreeMap: free hosted OpenStreetMap vector tiles, no API key. The style carries its own OSM attribution. */
const BASEMAP_STYLE_URL = "https://tiles.openfreemap.org/styles/liberty";
const GREAT_BRITAIN_VIEW = { center: [-3.2, 54.6] as [number, number], zoom: 4.8 };

export interface HikingMap {
  map: MapLibreMap;
  scaleControl: ScaleControl;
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
  map.addControl(new AttributionControl({ compact: false }), "bottom-right");
  map.addControl(new NavigationControl({ showCompass: false }), "top-right");
  map.addControl(scaleControl, "bottom-left");
  return { map, scaleControl };
}
