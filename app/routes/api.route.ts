import { ROUTE_DATA_CACHE_CONTROL } from "~/lib/cache-control";
import { findRouteBySlug } from "~/lib/routes.server";

import type { Route } from "./+types/api.route";

/** One route with its stats, its parent (for stages and variants), its stages and its variants. */
export async function loader({ params }: Route.LoaderArgs) {
  const route = await findRouteBySlug(params.slug);
  if (!route) return Response.json({ error: `No route called ${params.slug}` }, { status: 404 });
  return Response.json({ route }, { headers: { "Cache-Control": ROUTE_DATA_CACHE_CONTROL } });
}
