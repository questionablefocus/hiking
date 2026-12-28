import type { LayerSpecification, Map as MapLibreMap } from "maplibre-gl";

// Browser-only (.client), like hiking-map.client.ts. What our own map overlays share.

/**
 * Our overlays carry the OpenStreetMap credit themselves, so it never depends on the basemap's (PLAN 1.12).
 * Written exactly as OpenFreeMap writes it, so MapLibre shows it once while that basemap's credit is there.
 */
export const OSM_ATTRIBUTION = '<a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap</a>';

/** Every overlay layer, bottom to top. Each layer is added when its data first arrives, in whatever order. */
const OVERLAY_LAYERS_BOTTOM_TO_TOP = [
  "route-lines-casing",
  "route-lines",
  "route-lines-tap-target",
  "places",
  "places-selected",
  "route-highlight",
] as const;

export type OverlayLayerId = (typeof OVERLAY_LAYERS_BOTTOM_TO_TOP)[number];

/** Adds an overlay layer in its place in the stack, below any overlay already added that belongs above it. */
export function addOverlayLayer(map: MapLibreMap, layer: LayerSpecification & { id: OverlayLayerId }) {
  const layersAbove = OVERLAY_LAYERS_BOTTOM_TO_TOP.slice(OVERLAY_LAYERS_BOTTOM_TO_TOP.indexOf(layer.id) + 1);
  map.addLayer(
    layer,
    layersAbove.find((id) => map.getLayer(id)),
  );
}
