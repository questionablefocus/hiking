import type { ExpressionSpecification, GeoJSONSource, Map as MapLibreMap } from "maplibre-gl";

import { addOverlayLayer, OSM_ATTRIBUTION } from "./map-overlays.client";
import { ROUTE_LINE_COLOUR } from "./route-colours";
import type { Position, RouteLines } from "./route-data";

// Browser-only (.client), like hiking-map.client.ts.

const SOURCE_ID = "route-lines";
const TAP_TARGET_LAYER_ID = "route-lines-tap-target";
const HIGHLIGHT_SOURCE_ID = "route-highlight";

/**
 * A regional route from the browsing overview. National and international trails, and a single route on its own
 * page (no network given), are drawn bold at every zoom; regional ones are thinner and fainter until zoomed in.
 */
const IS_REGIONAL: ExpressionSpecification = [
  "all",
  ["has", "network"],
  ["!", ["in", ["get", "network"], ["literal", ["iwn", "nwn"]]]],
];

/** A width by zoom, thinner for regional routes. */
function widthByZoom(
  regionalAtUkZoom: number,
  boldAtUkZoom: number,
  regionalZoomedIn: number,
  boldZoomedIn: number,
): ExpressionSpecification {
  return [
    "interpolate",
    ["linear"],
    ["zoom"],
    5,
    ["case", IS_REGIONAL, regionalAtUkZoom, boldAtUkZoom],
    9,
    ["case", IS_REGIONAL, regionalZoomedIn, boldZoomedIn],
  ];
}

const REGIONAL_FADE: ExpressionSpecification = [
  "interpolate",
  ["linear"],
  ["zoom"],
  5,
  ["case", IS_REGIONAL, 0.55, 1],
  7.5,
  1,
];

function addRouteLinesLayers(map: MapLibreMap, lines: RouteLines) {
  map.addSource(SOURCE_ID, { type: "geojson", data: lines, attribution: OSM_ATTRIBUTION });
  const layout = { "line-join": "round", "line-cap": "round" } as const;
  addOverlayLayer(map, {
    id: "route-lines-casing",
    type: "line",
    source: SOURCE_ID,
    layout,
    paint: { "line-color": "#ffffff", "line-width": widthByZoom(2.5, 5.5, 5, 7), "line-opacity": REGIONAL_FADE },
  });
  addOverlayLayer(map, {
    id: "route-lines",
    type: "line",
    source: SOURCE_ID,
    layout,
    paint: { "line-color": ROUTE_LINE_COLOUR, "line-width": widthByZoom(1.2, 3, 3, 4), "line-opacity": REGIONAL_FADE },
  });
  // Wide and invisible, so a route is easy to tap on a phone.
  addOverlayLayer(map, {
    id: TAP_TARGET_LAYER_ID,
    type: "line",
    source: SOURCE_ID,
    layout,
    paint: { "line-color": "#000000", "line-width": 20, "line-opacity": 0 },
  });
}

/** Draws these route lines on the map, replacing any drawn before. */
export function showRouteLines(map: MapLibreMap, lines: RouteLines) {
  const source = map.getSource<GeoJSONSource>(SOURCE_ID);
  if (source) source.setData(lines);
  else addRouteLinesLayers(map, lines);
}

/** Calls `onSelect` with the slug of a route line that's clicked or tapped. */
export function onRouteLineSelected(map: MapLibreMap, onSelect: (slug: string) => void) {
  map.on("click", TAP_TARGET_LAYER_ID, (event) => {
    const slug = event.features?.[0]?.properties?.slug;
    if (typeof slug === "string") onSelect(slug);
  });
  map.on("mouseenter", TAP_TARGET_LAYER_ID, () => {
    map.getCanvas().style.cursor = "pointer";
  });
  map.on("mouseleave", TAP_TARGET_LAYER_ID, () => {
    map.getCanvas().style.cursor = "";
  });
}

/** Calls `onPoint` with the position under the pointer while it's over a route line (or where a finger taps one), and null when it leaves. */
export function onRouteLinePointed(map: MapLibreMap, onPoint: (position: Position | null) => void) {
  const reportPosition = (event: { lngLat: { lng: number; lat: number } }) =>
    onPoint([event.lngLat.lng, event.lngLat.lat]);
  map.on("mousemove", TAP_TARGET_LAYER_ID, reportPosition);
  map.on("click", TAP_TARGET_LAYER_ID, reportPosition);
  map.on("mouseleave", TAP_TARGET_LAYER_ID, () => onPoint(null));
}

/** Marks one point on the route, or clears the mark for null. */
export function showHighlightedPoint(map: MapLibreMap, position: Position | null) {
  const data = {
    type: "FeatureCollection" as const,
    features: position
      ? [{ type: "Feature" as const, properties: {}, geometry: { type: "Point" as const, coordinates: position } }]
      : [],
  };
  const source = map.getSource<GeoJSONSource>(HIGHLIGHT_SOURCE_ID);
  if (source) {
    source.setData(data);
    return;
  }
  map.addSource(HIGHLIGHT_SOURCE_ID, { type: "geojson", data });
  addOverlayLayer(map, {
    id: HIGHLIGHT_SOURCE_ID,
    type: "circle",
    source: HIGHLIGHT_SOURCE_ID,
    paint: {
      "circle-radius": 8,
      "circle-color": ROUTE_LINE_COLOUR,
      "circle-stroke-color": "#ffffff",
      "circle-stroke-width": 3,
    },
  });
}
