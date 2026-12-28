import { ROUTE_DATA_CACHE_CONTROL } from "~/lib/cache-control";
import { routeNotFoundResponse } from "~/lib/route-not-found.server";
import { findRouteBySlug } from "~/lib/routes.server";

import type { Route } from "./+types/api.route";

/** One route with its stats, its parent (for stages and variants), its stages and its variants. */
export async function loader({ params, request }: Route.LoaderArgs) {
  const route = await findRouteBySlug(params.slug);
  if (!route) return routeNotFoundResponse(request, params.slug);
  return Response.json({ route }, { headers: { "Cache-Control": ROUTE_DATA_CACHE_CONTROL } });
}
