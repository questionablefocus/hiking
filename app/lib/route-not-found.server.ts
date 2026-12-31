import { ROUTE_DATA_CACHE_CONTROL } from "./cache-control";
import { findCurrentSlugFor } from "./routes.server";

/** The same URL with the slug (the path segment after `routes`) swapped for another. */
function urlWithSlug(request: Request, slug: string): string {
  const url = new URL(request.url);
  const segments = url.pathname.split("/");
  const routesIndex = segments.findIndex((segment) => segment.toLowerCase() === "routes");
  if (routesIndex !== -1 && routesIndex + 1 < segments.length) {
    segments[routesIndex + 1] = slug;
    url.pathname = segments.join("/");
  }
  return url.href;
}

/**
 * A permanent redirect to the same page or API resource under the route's current slug, if `slug` is an old one.
 * Cached only briefly, because an old slug can later be given to another route.
 */
export async function redirectFromOldSlug(request: Request, slug: string): Promise<Response | null> {
  const currentSlug = await findCurrentSlugFor(slug);
  if (!currentSlug) return null;
  return new Response(null, {
    status: 301,
    headers: { Location: urlWithSlug(request, currentSlug), "Cache-Control": ROUTE_DATA_CACHE_CONTROL },
  });
}

/** For the API: a redirect if the route has moved to a new slug, otherwise a 404. */
export async function routeNotFoundResponse(request: Request, slug: string): Promise<Response> {
  return (
    (await redirectFromOldSlug(request, slug)) ??
    Response.json({ error: `No route called ${slug}` }, { status: 404, headers: { "Cache-Control": "no-store" } })
  );
}
