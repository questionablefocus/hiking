// Shared by the basemap refresh script (scripts/basemap/), the Worker that serves the tiles and the map style.

/** The R2 object naming the basemap build to serve. The refresh script writes it last, once the archive is in place. */
export const CURRENT_BASEMAP_BUILD_KEY = "basemap/current.json";

/** Fonts and sprites for the basemap style live under this R2 prefix, keyed as in protomaps/basemaps-assets. */
export const BASEMAP_ASSETS_PREFIX = "basemap/assets/";

export interface BasemapBuild {
  /** The Protomaps daily build the extract came from, as YYYYMMDD. */
  build: string;
  /** R2 key of the PMTiles archive. */
  archiveKey: string;
  archiveBytes: number;
  /** The protomaps/basemaps-assets commit the fonts and sprites came from. */
  assetsCommit: string;
}

/**
 * The basemap's credit. Crediting Protomaps is optional, OpenStreetMap is required (docs/data-sources.md). It contains
 * the maps' "© OpenStreetMap" credit exactly (map-overlays.client.ts), so MapLibre shows that only once.
 */
export const PROTOMAPS_ATTRIBUTION =
  '<a href="https://protomaps.com" target="_blank">Protomaps</a> <a href="https://www.openstreetmap.org/copyright" target="_blank">© OpenStreetMap</a>';
