import type { GeoJSONSource, Map as MapLibreMap } from "maplibre-gl";

import { addOverlayLayer, OSM_ATTRIBUTION } from "./map-overlays.client";
import { PLACE_CATEGORY_COLOURS, type PlaceAlongRoute } from "./place-data";

// Browser-only (.client), like hiking-map.client.ts. Places along the route as markers, one colour per category.

const SOURCE_ID = "places";
const NO_PLACE = "";

function placesAsGeoJson(places: PlaceAlongRoute[]) {
  return {
    type: "FeatureCollection" as const,
    features: places.map((place) => ({
      type: "Feature" as const,
      properties: { id: place.id, colour: PLACE_CATEGORY_COLOURS[place.category] },
      geometry: { type: "Point" as const, coordinates: [place.lon, place.lat] },
    })),
  };
}

function addPlacesLayers(map: MapLibreMap, places: PlaceAlongRoute[]) {
  map.addSource(SOURCE_ID, { type: "geojson", data: placesAsGeoJson(places), attribution: OSM_ATTRIBUTION });
  addOverlayLayer(map, {
    id: "places",
    type: "circle",
    source: SOURCE_ID,
    paint: {
      "circle-radius": ["interpolate", ["linear"], ["zoom"], 7, 4, 13, 7],
      "circle-color": ["get", "colour"],
      "circle-stroke-color": "#ffffff",
      "circle-stroke-width": 1.5,
    },
  });
  addOverlayLayer(map, {
    id: "places-selected",
    type: "circle",
    source: SOURCE_ID,
    filter: ["==", ["get", "id"], NO_PLACE],
    paint: {
      "circle-radius": 11,
      "circle-color": ["get", "colour"],
      "circle-stroke-color": "#1c1917",
      "circle-stroke-width": 3,
    },
  });
}

/** Shows these places as markers, replacing any shown before. */
export function showPlaces(map: MapLibreMap, places: PlaceAlongRoute[]) {
  const source = map.getSource<GeoJSONSource>(SOURCE_ID);
  if (source) source.setData(placesAsGeoJson(places));
  else addPlacesLayers(map, places);
}

/** Enlarges one place's marker (or none, for null), and brings it into view if it's off screen. */
export function showSelectedPlace(map: MapLibreMap, place: PlaceAlongRoute | null) {
  if (!map.getLayer("places-selected")) return;
  map.setFilter("places-selected", ["==", ["get", "id"], place?.id ?? NO_PLACE]);
  if (place && !map.getBounds().contains([place.lon, place.lat])) map.easeTo({ center: [place.lon, place.lat] });
}

/** Calls `onSelect` with the ID of a place whose marker is clicked or tapped. */
export function onPlaceMarkerSelected(map: MapLibreMap, onSelect: (placeId: string) => void) {
  map.on("click", "places", (event) => {
    const placeId = event.features?.[0]?.properties?.id;
    if (typeof placeId === "string") onSelect(placeId);
  });
  map.on("mouseenter", "places", () => {
    map.getCanvas().style.cursor = "pointer";
  });
  map.on("mouseleave", "places", () => {
    map.getCanvas().style.cursor = "";
  });
}
