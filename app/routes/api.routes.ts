import { ROUTE_DATA_CACHE_CONTROL } from "~/lib/cache-control";
import { InvalidRouteFilter, routeFiltersFromSearchParams } from "~/lib/route-filters";
import { listRoutes } from "~/lib/routes.server";

import type { Route } from "./+types/api.routes";

/** Routes matching the filters in the query string. Main routes only unless `kind` says otherwise. */
export async function loader({ request }: Route.LoaderArgs) {
  try {
    const filters = routeFiltersFromSearchParams(new URL(request.url).searchParams);
    return Response.json(
      { routes: await listRoutes(filters) },
      { headers: { "Cache-Control": ROUTE_DATA_CACHE_CONTROL } },
    );
  } catch (error) {
    if (error instanceof InvalidRouteFilter) return Response.json({ error: error.message }, { status: 400 });
    throw error;
  }
}
