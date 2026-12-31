import { ROUTE_FILE_CACHE_CONTROL } from "./cache-control";
import { routeNotFoundResponse } from "./route-not-found.server";
import { findRouteFiles, readRouteFile } from "./routes.server";

const CONTENT_TYPES = { geometry: "application/geo+json", profile: "application/json" } as const;

/**
 * Sends a route's geometry or elevation profile straight from R2, with an ETag so browsers can revalidate
 * cheaply. Responds 304 when the browser's copy is current, 301 for an old slug and 404 for an unknown route.
 */
export async function routeFileResponse(request: Request, slug: string, file: keyof typeof CONTENT_TYPES) {
  const route = await findRouteFiles(slug);
  if (!route) return routeNotFoundResponse(request, slug);

  const key = file === "geometry" ? route.geometryKey : route.profileKey;
  const object = await readRouteFile(key, request.headers);
  if (!object) {
    return Response.json(
      { error: `The ${file} of ${slug} is missing` },
      { status: 404, headers: { "Cache-Control": "no-store" } },
    );
  }

  const headers = new Headers({
    "Content-Type": CONTENT_TYPES[file],
    "Cache-Control": ROUTE_FILE_CACHE_CONTROL,
    ETag: object.httpEtag,
  });
  return "body" in object ? new Response(object.body, { headers }) : new Response(null, { status: 304, headers });
}
