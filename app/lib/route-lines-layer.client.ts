import type {
  ExpressionSpecification,
  GeoJSONSource,
  MapLayerMouseEvent,
  Map as MapLibreMap,
  PointLike,
} from "maplibre-gl";

import {
  addOverlayLayer,
  EMPTY_FEATURE_COLLECTION,
  hasRenderedFeaturesAt,
  OSM_ATTRIBUTION,
  PLACE_LAYER_IDS,
  ROUTE_TAP_TARGET_LAYER_ID,
} from "./map-overlays.client";
import { HIGHLIGHTED_ROUTE_LINE_COLOUR, ROUTE_LINE_COLOUR } from "./route-colours";
import type { Position, RouteLines } from "./route-data";

// Browser-only (.client), like hiking-map.client.ts.

const SOURCE_ID = "route-lines";
const TAP_TARGET_LAYER_ID = ROUTE_TAP_TARGET_LAYER_ID;
const HIGHLIGHTED_LINE_LAYER_ID = "route-lines-highlighted";
const HIGHLIGHT_SOURCE_ID = "route-highlight";

/**
 * A line marked regional (when browsing every route) is thinner and fainter until zoomed in; any other line (a
 * national trail, or a single route on its own page) is drawn bold.
 */
const IS_REGIONAL: ExpressionSpecification = ["==", ["get", "regional"], true];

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

/** Matches the line of the route with this slug; the empty slug matches none. */
function lineOfRoute(slug: string | null): ExpressionSpecification {
  return ["==", ["get", "slug"], slug ?? ""];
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
    paint: { "line-color": "#ffffff", "line-width": widthByZoom(2.5, 7, 5, 7), "line-opacity": REGIONAL_FADE },
  });
  addOverlayLayer(map, {
    id: "route-lines",
    type: "line",
    source: SOURCE_ID,
    layout,
    paint: { "line-color": ROUTE_LINE_COLOUR, "line-width": widthByZoom(1.2, 4, 3, 4), "line-opacity": REGIONAL_FADE },
  });
  addOverlayLayer(map, {
    id: HIGHLIGHTED_LINE_LAYER_ID,
    type: "line",
    source: SOURCE_ID,
    layout,
    filter: lineOfRoute(null),
    paint: { "line-color": HIGHLIGHTED_ROUTE_LINE_COLOUR, "line-width": 6 },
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

/** Draws these route lines on the map, replacing any drawn before, or clears them for null. */
export function showRouteLines(map: MapLibreMap, lines: RouteLines | null) {
  const source = map.getSource<GeoJSONSource>(SOURCE_ID);
  if (!source) {
    if (lines) addRouteLinesLayers(map, lines);
    return;
  }
  source.setData(lines ?? EMPTY_FEATURE_COLLECTION);
}

/** Picks out one route's line from the others (drawn darker and wider), or none for null. */
export function showHighlightedRouteLine(map: MapLibreMap, slug: string | null) {
  if (map.getLayer(HIGHLIGHTED_LINE_LAYER_ID)) map.setFilter(HIGHLIGHTED_LINE_LAYER_ID, lineOfRoute(slug));
}

function slugOfRouteLineUnder(event: MapLayerMouseEvent): string | null {
  const slug = event.features?.[0]?.properties?.slug;
  return typeof slug === "string" ? slug : null;
}

/** How a route line was picked: a click with a mouse (after hovering over it), or a tap with a finger or pen. */
export type RouteLinePointer = "mouse" | "touch";

/**
 * The kind of pointer last used on the map. Browsers follow a tap with mouse events, so this tells a mouse
 * hovering over a line from the mouse events a tap leaves behind.
 */
function lastPointerTypeOn(map: MapLibreMap): () => string {
  let lastPointerType = "mouse";
  const recordPointerType = (event: PointerEvent) => {
    lastPointerType = event.pointerType;
  };
  map.getCanvasContainer().addEventListener("pointerdown", recordPointerType);
  map.getCanvasContainer().addEventListener("pointermove", recordPointerType);
  return () => lastPointerType;
}

/**
 * Calls `onSelect` with the slug of a route line that's clicked or tapped, and how, and `onHover` with the slug of
 * the line a mouse is over (null once it leaves them, or when empty map is clicked after a tap).
 */
export function onRouteLineSelected(
  map: MapLibreMap,
  {
    onSelect,
    onHover,
    isInteractive,
    isOverOtherInteractive,
  }: {
    onSelect: (slug: string, pointer: RouteLinePointer) => void;
    onHover: (slug: string | null) => void;
    isInteractive: () => boolean;
    isOverOtherInteractive: (point: PointLike) => boolean;
  },
) {
  const lastPointerType = lastPointerTypeOn(map);
  map.on("click", TAP_TARGET_LAYER_ID, (event) => {
    // A place marker sits above the route line and takes precedence over clicking the line underneath.
    if (hasRenderedFeaturesAt(map, event.point, PLACE_LAYER_IDS)) return;
    const slug = slugOfRouteLineUnder(event);
    if (slug) onSelect(slug, lastPointerType() === "mouse" ? "mouse" : "touch");
  });
  map.on("click", (event) => {
    if (hasRenderedFeaturesAt(map, event.point, [TAP_TARGET_LAYER_ID, ...PLACE_LAYER_IDS])) return;
    onHover(null);
  });
  map.on("mousemove", TAP_TARGET_LAYER_ID, (event) => {
    if (lastPointerType() === "mouse") onHover(slugOfRouteLineUnder(event));
  });
  map.on("mouseenter", TAP_TARGET_LAYER_ID, () => {
    if (isInteractive()) map.getCanvas().style.cursor = "pointer";
  });
  map.on("mouseleave", TAP_TARGET_LAYER_ID, (event) => {
    if (!isOverOtherInteractive(event.point)) map.getCanvas().style.cursor = "";
    if (lastPointerType() === "mouse") onHover(null);
  });
}

/** Calls `onPoint` with the position under the pointer while it's over a route line (or where a finger taps one), and null when a mouse leaves. */
export function onRouteLinePointed(map: MapLibreMap, onPoint: (position: Position | null) => void) {
  const lastPointerType = lastPointerTypeOn(map);
  const reportPosition = (event: MapLayerMouseEvent) => {
    if (hasRenderedFeaturesAt(map, event.point, PLACE_LAYER_IDS)) return;
    onPoint([event.lngLat.lng, event.lngLat.lat]);
  };
  map.on("mousemove", TAP_TARGET_LAYER_ID, (event) => {
    if (lastPointerType() === "mouse") reportPosition(event);
  });
  map.on("click", TAP_TARGET_LAYER_ID, reportPosition);
  map.on("mouseleave", TAP_TARGET_LAYER_ID, () => {
    if (lastPointerType() === "mouse") onPoint(null);
  });
}

/** Marks one point on the route, or clears the mark for null. */
export function showHighlightedPoint(map: MapLibreMap, position: Position | null) {
  const source = map.getSource<GeoJSONSource>(HIGHLIGHT_SOURCE_ID);
  if (!source && !position) return;
  const data = {
    type: "FeatureCollection" as const,
    features: position
      ? [{ type: "Feature" as const, properties: {}, geometry: { type: "Point" as const, coordinates: position } }]
      : [],
  };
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
