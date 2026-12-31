import type { GeoJSONSource, MapLayerMouseEvent, Map as MapLibreMap, PointLike } from "maplibre-gl";

import {
  addOverlayLayer,
  bringIntoUncoveredView,
  EMPTY_FEATURE_COLLECTION,
  hasRenderedFeaturesAt,
  OSM_ATTRIBUTION,
  PLACE_LAYER_IDS,
} from "./map-overlays.client";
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

/** Shows these places as markers, replacing any shown before, or clears them for null. */
export function showPlaces(map: MapLibreMap, places: PlaceAlongRoute[] | null) {
  const source = map.getSource<GeoJSONSource>(SOURCE_ID);
  if (!source) {
    if (places) addPlacesLayers(map, places);
    return;
  }
  source.setData(places ? placesAsGeoJson(places) : EMPTY_FEATURE_COLLECTION);
}

/** Enlarges one place's marker (or none, for null), and brings it into view if it's off screen or under the sheet. */
export function showSelectedPlace(map: MapLibreMap, place: PlaceAlongRoute | null) {
  if (!map.getLayer("places-selected")) return;
  map.setFilter("places-selected", ["==", ["get", "id"], place?.id ?? NO_PLACE]);
  if (place) bringIntoUncoveredView(map, [place.lon, place.lat]);
}

/** Calls `onSelect` with the ID of a place whose marker (normal or selected) is clicked or tapped. */
export function onPlaceMarkerSelected(
  map: MapLibreMap,
  {
    onSelect,
    isInteractive,
    isOverOtherInteractive,
  }: {
    onSelect: (placeId: string) => void;
    isInteractive: () => boolean;
    isOverOtherInteractive: (point: PointLike) => boolean;
  },
) {
  // Handle clicks on both "places" and "places-selected", deduplicating when both layers overlap the same marker.
  let lastClickEvent: MouseEvent | null = null;
  const handleClick = (event: MapLayerMouseEvent) => {
    if (event.originalEvent === lastClickEvent) return;
    lastClickEvent = event.originalEvent;
    const placeId = event.features?.[0]?.properties?.id;
    if (typeof placeId === "string") onSelect(placeId);
  };
  for (const layerId of PLACE_LAYER_IDS) {
    map.on("click", layerId, handleClick);
    map.on("mouseenter", layerId, () => {
      if (isInteractive()) map.getCanvas().style.cursor = "pointer";
    });
    map.on("mouseleave", layerId, (event) => {
      if (hasRenderedFeaturesAt(map, event.point, PLACE_LAYER_IDS) && isInteractive()) return;
      if (isOverOtherInteractive(event.point)) return;
      map.getCanvas().style.cursor = "";
    });
  }
}
