import { env } from "cloudflare:workers";

import { type Basemap, basemapFor } from "./basemap";

/** The basemap for this page request: `?basemap=` if given, else the Worker's `BASEMAP` setting. */
export function requestedBasemap(request: Request): Basemap {
  return basemapFor(request.url, env.BASEMAP);
}
