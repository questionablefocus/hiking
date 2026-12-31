import type { LayerSpecification, Map as MapLibreMap } from "maplibre-gl";

// Browser-only (.client), like hiking-map.client.ts. What our own map overlays share.

/**
 * The OpenStreetMap credit, "© OpenStreetMap" linked to its copyright page (PLAN 1.12). Every map shows it, and our
 * overlays carry it too, so it never depends on the basemap's. MapLibre shows it once: it leaves out a credit that
 * another contains, and the Protomaps credit contains this one.
 */
export const OSM_ATTRIBUTION = '<a href="https://www.openstreetmap.org/copyright" target="_blank">© OpenStreetMap</a>';

/** Every map links to the data sources and licences page, where each source's full notice is. */
export const SOURCES_AND_LICENCES_ATTRIBUTION = '<a href="/data">Sources and licences</a>';
/** The same link, short enough for the credits to fit a phone's map on one line or two short ones. */
export const SHORT_SOURCES_ATTRIBUTION = '<a href="/data" aria-label="Sources and licences">Sources</a>';

/** Every overlay layer, bottom to top. Each layer is added when its data first arrives, in whatever order. */
const OVERLAY_LAYERS_BOTTOM_TO_TOP = [
  "route-lines-casing",
  "route-lines",
  "route-lines-highlighted",
  "route-lines-tap-target",
  "plan-days",
  "places",
  "places-selected",
  "plan-overnights",
  "plan-overnight-labels",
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

/** Elements laid over the map, such as the bottom sheet on small screens, carry this attribute. */
export const COVERS_MAP_ATTRIBUTE = "data-covers-map";
const VISIBLE_MARGIN_PX = 40;

/** How far down the map stays uncovered, in pixels from its top: above the bottom sheet, wherever it is. */
function uncoveredMapHeight(map: MapLibreMap): number {
  const mapBox = map.getContainer().getBoundingClientRect();
  let uncoveredBottom = mapBox.bottom;
  for (const overlay of document.querySelectorAll(`[${COVERS_MAP_ATTRIBUTE}]`)) {
    const box = overlay.getBoundingClientRect();
    const coversMapBottom = box.left < mapBox.right && box.right > mapBox.left && box.bottom >= mapBox.bottom;
    if (coversMapBottom) uncoveredBottom = Math.min(uncoveredBottom, box.top);
  }
  return Math.max(0, uncoveredBottom - mapBox.top);
}

/**
 * Pans the map, if needed, so a point sits in the part of the map that isn't covered by the bottom sheet:
 * centred in that part if it was off screen or hidden.
 */
export function bringIntoUncoveredView(map: MapLibreMap, position: [number, number]) {
  const uncoveredHeight = uncoveredMapHeight(map);
  const { x, y } = map.project(position);
  const { width, height } = map.getContainer().getBoundingClientRect();
  const isInView =
    x >= VISIBLE_MARGIN_PX &&
    x <= width - VISIBLE_MARGIN_PX &&
    y >= VISIBLE_MARGIN_PX &&
    y <= uncoveredHeight - VISIBLE_MARGIN_PX;
  if (!isInView) map.easeTo({ center: position, offset: [0, (uncoveredHeight - height) / 2] });
}
