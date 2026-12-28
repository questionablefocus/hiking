import { ROUTE_FILE_CACHE_CONTROL } from "~/lib/cache-control";
import { routeGpx } from "~/lib/route-gpx";
import { routeNotFoundResponse } from "~/lib/route-not-found.server";
import { findRouteFiles, readRouteGeometry, readRouteProfile } from "~/lib/routes.server";

import type { Route } from "./+types/api.route-gpx";

/** The route as a GPX track to download, with heights and the data licence notices. */
export async function loader({ request, params }: Route.LoaderArgs) {
  const route = await findRouteFiles(params.slug);
  if (!route) return routeNotFoundResponse(request, params.slug);

  const [geometry, profile] = await Promise.all([
    readRouteGeometry(route.geometryKey),
    readRouteProfile(route.profileKey),
  ]);
  if (!geometry) return Response.json({ error: `The geometry of ${params.slug} is missing` }, { status: 404 });

  const gpx = routeGpx({
    name: route.name,
    pageUrl: new URL(`/routes/${route.slug}`, request.url).href,
    geometry,
    profile,
    generatedAt: new Date(),
  });
  return new Response(gpx, {
    headers: {
      "Content-Type": "application/gpx+xml",
      "Content-Disposition": `attachment; filename="${route.slug}.gpx"`,
      "Cache-Control": ROUTE_FILE_CACHE_CONTROL,
    },
  });
}
