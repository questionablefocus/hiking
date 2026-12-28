import { routeFileResponse } from "~/lib/route-file-response.server";

import type { Route } from "./+types/api.route-geometry";

/** The route line as a GeoJSON Feature: a MultiLineString with one line per walkable piece. */
export function loader({ request, params }: Route.LoaderArgs) {
  return routeFileResponse(request, params.slug, "geometry");
}
