/**
 * Which basemap the map draws: OpenFreeMap's hosted tiles, or our own Protomaps tiles served from R2 (PLAN A5).
 * The `BASEMAP` Worker variable sets the default (production: openfreemap, PR previews: protomaps), and
 * `?basemap=openfreemap|protomaps` on any page overrides it, to compare the two.
 */
export const BASEMAPS = ["openfreemap", "protomaps"] as const;

export type Basemap = (typeof BASEMAPS)[number];

function isBasemap(value: string | null | undefined): value is Basemap {
  return BASEMAPS.includes(value as Basemap);
}

/** The basemap a page request asks for, falling back to the configured default, then OpenFreeMap. */
export function basemapFor(requestUrl: string, configuredDefault: string | undefined): Basemap {
  const requested = new URL(requestUrl).searchParams.get("basemap");
  if (isBasemap(requested)) return requested;
  return isBasemap(configuredDefault) ? configuredDefault : "openfreemap";
}
