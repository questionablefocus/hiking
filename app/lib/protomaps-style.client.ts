import { LIGHT, layers } from "@protomaps/basemaps";
import { addProtocol, type LayerSpecification, type StyleSpecification } from "maplibre-gl";
import { Protocol } from "pmtiles";

import {
  BASEMAP_ARCHIVE_KEY,
  BASEMAP_ASSETS_PREFIX,
  PROTOMAPS_ATTRIBUTION,
  PUBLIC_BASEMAP_ORIGIN,
} from "./protomaps-basemap";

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

const ASSETS_URL = `${PUBLIC_BASEMAP_ORIGIN}/${BASEMAP_ASSETS_PREFIX}`;
let isPmtilesProtocolAdded = false;

/** Lets MapLibre read `pmtiles://` sources: tiles come from byte ranges of one archive, not a tile server. */
function addPmtilesProtocolOnce() {
  if (isPmtilesProtocolAdded) return;
  addProtocol("pmtiles", new Protocol().tile);
  isPmtilesProtocolAdded = true;
}

/**
 * The Protomaps basemap. The browser reads tiles, fonts and sprites straight from the public R2 bucket, so they cost no
 * Worker requests.
 */
export function protomapsStyle(): StyleSpecification {
  addPmtilesProtocolOnce();
  return {
    version: 8,
    glyphs: `${ASSETS_URL}fonts/{fontstack}/{range}.pbf`,
    sprite: `${ASSETS_URL}sprites/v4/light`,
    sources: {
      protomaps: {
        type: "vector",
        url: `pmtiles://${PUBLIC_BASEMAP_ORIGIN}/${BASEMAP_ARCHIVE_KEY}`,
        attribution: PROTOMAPS_ATTRIBUTION,
      },
    },
    layers: layers("protomaps", OUTDOOR_FLAVOUR, { lang: "en" }).map(withVisibleFootpaths),
  };
}
