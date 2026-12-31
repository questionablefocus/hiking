import { env, waitUntil } from "cloudflare:workers";

import { ROUTE_FILE_CACHE_CONTROL } from "~/lib/cache-control";
import { readCachedText, writeCachedText } from "~/lib/edge-cache.server";
import { routeGpx } from "~/lib/route-gpx";
import { routeNotFoundResponse } from "~/lib/route-not-found.server";
import { findRouteFiles, readRouteGeometry, readRouteProfile } from "~/lib/routes.server";

import type { Route } from "./+types/api.route-gpx";

const GPX_CACHE_TTL_SECONDS = 30 * 24 * 60 * 60;

function stripWeakPrefix(tag: string): string {
  return tag.startsWith("W/") ? tag.slice(2) : tag;
}

function matchesIfNoneMatch(header: string | null, etag: string): boolean {
  if (!header) return false;
  const trimmed = header.trim();
  if (trimmed === "*") return true;
  const target = stripWeakPrefix(etag);
  return trimmed.split(",").some((candidate) => stripWeakPrefix(candidate.trim()) === target);
}

function gpxHeaders(slug: string, etag: string): HeadersInit {
  const safeSlug = slug.replace(/[^a-zA-Z0-9._-]/g, "-") || "route";
  return {
    "Content-Type": "application/gpx+xml",
    "Content-Disposition": `attachment; filename="${safeSlug}.gpx"`,
    "Cache-Control": ROUTE_FILE_CACHE_CONTROL,
    ETag: etag,
  };
}

function generatedAtFrom(importedAt: string): Date {
  const parsed = new Date(importedAt);
  return Number.isNaN(parsed.getTime()) ? new Date(0) : parsed;
}

/** The route as a GPX track to download, with heights and the data licence notices. */
export async function loader({ request, params }: Route.LoaderArgs) {
  const route = await findRouteFiles(params.slug);
  if (!route) return routeNotFoundResponse(request, params.slug);

  const [geometryHead, profileHead] = await Promise.all([
    env.ASSETS_BUCKET.head(route.geometryKey),
    env.ASSETS_BUCKET.head(route.profileKey),
  ]);
  if (!geometryHead) {
    return Response.json(
      { error: `The geometry of ${params.slug} is missing` },
      { status: 404, headers: { "Cache-Control": "no-store" } },
    );
  }

  const etag = `"${[geometryHead.etag, profileHead?.etag ?? "none", route.importedAt].join("-")}"`;
  const headers = gpxHeaders(route.slug, etag);
  if (matchesIfNoneMatch(request.headers.get("If-None-Match"), etag)) {
    return new Response(null, { status: 304, headers });
  }

  const pageUrl = new URL(`/routes/${route.slug}`, request.url).href;
  const cacheKey = `route-gpx/v1/${route.id}/${etag}/${pageUrl}`;
  const cached = await readCachedText(cacheKey);
  if (cached !== null) return new Response(cached, { headers });

  const [geometry, profile] = await Promise.all([
    readRouteGeometry(route.geometryKey),
    readRouteProfile(route.profileKey),
  ]);
  if (!geometry) {
    return Response.json(
      { error: `The geometry of ${params.slug} is missing` },
      { status: 404, headers: { "Cache-Control": "no-store" } },
    );
  }

  const gpx = routeGpx({
    name: route.name,
    pageUrl,
    geometry,
    profile,
    generatedAt: generatedAtFrom(route.importedAt),
  });
  waitUntil(writeCachedText(cacheKey, gpx, GPX_CACHE_TTL_SECONDS));
  return new Response(gpx, { headers });
}
