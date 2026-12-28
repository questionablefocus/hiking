import type { GeoJSONSource, Map as MapLibreMap } from "maplibre-gl";

import { addOverlayLayer, OSM_ATTRIBUTION } from "./map-overlays.client";
import type { TripOverlay } from "./trip-overlay";

// Browser-only (.client), like hiking-map.client.ts. A planned trip: day stretches and numbered nights.

const DAYS_SOURCE_ID = "plan-days";
const OVERNIGHTS_SOURCE_ID = "plan-overnights";

function daysAsGeoJson(overlay: TripOverlay | null) {
  return {
    type: "FeatureCollection" as const,
    features: (overlay?.days ?? []).map((day) => ({
      type: "Feature" as const,
      properties: { day: day.walkingDayNumber, colour: day.colour },
      geometry: { type: "MultiLineString" as const, coordinates: day.lines },
    })),
  };
}

function overnightsAsGeoJson(overlay: TripOverlay | null) {
  return {
    type: "FeatureCollection" as const,
    features: (overlay?.overnights ?? []).map((overnight) => ({
      type: "Feature" as const,
      properties: { night: String(overnight.night) },
      geometry: { type: "Point" as const, coordinates: overnight.position },
    })),
  };
}

function addTripLayers(map: MapLibreMap, overlay: TripOverlay | null) {
  map.addSource(DAYS_SOURCE_ID, { type: "geojson", data: daysAsGeoJson(overlay), attribution: OSM_ATTRIBUTION });
  map.addSource(OVERNIGHTS_SOURCE_ID, { type: "geojson", data: overnightsAsGeoJson(overlay) });
  addOverlayLayer(map, {
    id: "plan-days",
    type: "line",
    source: DAYS_SOURCE_ID,
    layout: { "line-join": "round", "line-cap": "round" },
    paint: { "line-color": ["get", "colour"], "line-width": 5 },
  });
  addOverlayLayer(map, {
    id: "plan-overnights",
    type: "circle",
    source: OVERNIGHTS_SOURCE_ID,
    paint: {
      "circle-radius": 10,
      "circle-color": "#1c1917",
      "circle-stroke-color": "#ffffff",
      "circle-stroke-width": 2,
    },
  });
  addOverlayLayer(map, {
    id: "plan-overnight-labels",
    type: "symbol",
    source: OVERNIGHTS_SOURCE_ID,
    layout: {
      "text-field": ["get", "night"],
      "text-font": ["Noto Sans Bold"],
      "text-size": 12,
      "text-allow-overlap": true,
    },
    paint: { "text-color": "#ffffff" },
  });
}

/** Draws a planned trip, replacing any drawn before, or clears it for null. */
export function showTripOverlay(map: MapLibreMap, overlay: TripOverlay | null) {
  const days = map.getSource<GeoJSONSource>(DAYS_SOURCE_ID);
  if (!days) {
    if (overlay) addTripLayers(map, overlay);
    return;
  }
  days.setData(daysAsGeoJson(overlay));
  map.getSource<GeoJSONSource>(OVERNIGHTS_SOURCE_ID)?.setData(overnightsAsGeoJson(overlay));
}
