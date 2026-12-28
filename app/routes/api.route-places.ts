import { ROUTE_DATA_CACHE_CONTROL } from "~/lib/cache-control";
import { findPlacesAlongRoute } from "~/lib/places-along-route.server";
import { InvalidPlacesQuery, placesQueryFromSearchParams } from "~/lib/places-query";
import { routeNotFoundResponse } from "~/lib/route-not-found.server";
import { findRouteFiles } from "~/lib/routes.server";

import type { Route } from "./+types/api.route-places";

/** Places within a radius of the route, in the order you'd pass them, each with its distance off the route. */
export async function loader({ request, params }: Route.LoaderArgs) {
  let query;
  try {
    query = placesQueryFromSearchParams(new URL(request.url).searchParams);
  } catch (error) {
    if (error instanceof InvalidPlacesQuery) return Response.json({ error: error.message }, { status: 400 });
    throw error;
  }

  const route = await findRouteFiles(params.slug);
  if (!route) return routeNotFoundResponse(request, params.slug);
  const places = await findPlacesAlongRoute(route, query);
  if (!places) return Response.json({ error: `The line of ${params.slug} is missing` }, { status: 404 });
  return Response.json(
    { radiusM: query.radiusM, categories: query.categories, places },
    { headers: { "Cache-Control": ROUTE_DATA_CACHE_CONTROL } },
  );
}
