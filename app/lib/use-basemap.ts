import { useRouteLoaderData } from "react-router";

import type { loader as rootLoader } from "~/root";

import type { Basemap } from "./basemap";

/** The basemap chosen when the visit started (see the root loader). */
export function useBasemap(): Basemap {
  return useRouteLoaderData<typeof rootLoader>("root")?.basemap ?? "openfreemap";
}
