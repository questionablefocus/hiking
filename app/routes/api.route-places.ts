import { ROUTE_DATA_CACHE_CONTROL } from "~/lib/cache-control";
import { placesAlongRouteJson } from "~/lib/places-along-route.server";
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
  const placesJson = await placesAlongRouteJson(route, query);
  if (placesJson === null) return Response.json({ error: `The line of ${params.slug} is missing` }, { status: 404 });
  // The places arrive as JSON text and go out as they are, rather than being parsed and serialised again.
  const body = `{"radiusM":${query.radiusM},"categories":${JSON.stringify(query.categories)},"nearKm":${query.nearKm ?? null},"places":${placesJson}}`;
  return new Response(body, {
    headers: { "Content-Type": "application/json", "Cache-Control": ROUTE_DATA_CACHE_CONTROL },
  });
}
