// Shared by the basemap refresh script (scripts/basemap/) and the map style.

/**
 * The public R2 bucket (`hiking-public`) behind its custom domain. Browsers read the basemap straight from it, with
 * HTTP range requests, so map tiles never cost a Worker request.
 */
export const PUBLIC_BASEMAP_ORIGIN = "https://hiking-tiles.questionablefocus.com";

/** The PMTiles archive: the UK and Ireland, zoom 0–15. Each monthly refresh replaces it in place. */
export const BASEMAP_ARCHIVE_KEY = "basemap/uk.pmtiles";

/** Fonts and sprites for the basemap style live under this prefix, keyed as in protomaps/basemaps-assets. */
export const BASEMAP_ASSETS_PREFIX = "basemap/assets/";

/**
 * The basemap's credit. Crediting Protomaps is optional, OpenStreetMap is required (docs/data-sources.md). It contains
 * our overlays' OpenStreetMap credit exactly, so MapLibre shows that only once.
 */
export const PROTOMAPS_ATTRIBUTION =
  '<a href="https://protomaps.com" target="_blank">Protomaps</a> © <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap</a>';
