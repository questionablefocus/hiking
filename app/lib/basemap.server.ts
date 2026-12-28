import { env } from "cloudflare:workers";

import { type Basemap, basemapFor } from "./basemap";
import { type BasemapBuild, CURRENT_BASEMAP_BUILD_KEY } from "./basemap-build";

/** The basemap for this page request: `?basemap=` if given, else the Worker's `BASEMAP` setting. */
export function requestedBasemap(request: Request): Basemap {
  return basemapFor(request.url, env.BASEMAP);
}

/** The date of the Protomaps build our basemap serves (YYYY-MM-DD), or null if none has been published. */
export async function publishedProtomapsBuildDate(): Promise<string | null> {
  const object = await env.ASSETS_BUCKET.get(CURRENT_BASEMAP_BUILD_KEY);
  if (!object) return null;
  const { build } = await object.json<BasemapBuild>();
  return `${build.slice(0, 4)}-${build.slice(4, 6)}-${build.slice(6, 8)}`;
}
