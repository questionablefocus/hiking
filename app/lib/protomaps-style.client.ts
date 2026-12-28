import { LIGHT, layers } from "@protomaps/basemaps";
import type { LayerSpecification, StyleSpecification } from "maplibre-gl";

// Browser-only (.client), and loaded only when the Protomaps basemap is chosen.

/** Footpaths, bridleways and tracks: a brown that stands out on the light flavour and stays apart from route lines. */
const FOOTPATH_COLOUR = "#8d6e63";

/** Protomaps' light flavour, with footpaths and tracks drawn darker than its near-white default. */
const OUTDOOR_FLAVOUR = { ...LIGHT, other: FOOTPATH_COLOUR, bridges_other: FOOTPATH_COLOUR };

const FOOTPATH_LAYER_IDS = new Set(["roads_other", "roads_bridges_other"]);

/** Dashed, and visible from zoom 13, where the light flavour starts them hairline-thin at 14. */
function withVisibleFootpaths(layer: LayerSpecification): LayerSpecification {
  if (layer.type !== "line" || !FOOTPATH_LAYER_IDS.has(layer.id)) return layer;
  return {
    ...layer,
    paint: {
      ...layer.paint,
      "line-width": ["interpolate", ["exponential", 1.6], ["zoom"], 13, 0.75, 16, 2, 20, 6],
      "line-dasharray": [3, 1.5],
    },
  };
}

/** The Protomaps basemap, with tiles, fonts and sprites all served by our Worker from R2. */
export function protomapsStyle(origin: string): StyleSpecification {
  return {
    version: 8,
    glyphs: `${origin}/tiles/basemap/assets/fonts/{fontstack}/{range}.pbf`,
    sprite: `${origin}/tiles/basemap/assets/sprites/v4/light`,
    // The TileJSON carries the attribution: "Protomaps © OpenStreetMap".
    sources: { protomaps: { type: "vector", url: `${origin}/tiles/basemap.json` } },
    layers: layers("protomaps", OUTDOOR_FLAVOUR, { lang: "en" }).map(withVisibleFootpaths),
  };
}
