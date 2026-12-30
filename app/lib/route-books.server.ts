import { env } from "cloudflare:workers";

import { ROUTE_DATA_CACHE_CONTROL } from "./cache-control";
import type { RouteBook, RouteBookEntry, RouteBookSummary } from "./route-books";
import { ROUTE_SUMMARY_COLUMNS, type RouteSummaryRow, routeSummariesFrom } from "./routes.server";

/**
 * Reads route books (`core.route_books`, docs/schema.md) for the public pages: published books only. A book keeps
 * its routes' IDs alone, joined to `routes` here, so a route the import has since removed, or turned into a stage or
 * variant, is simply left out. A route OSM recreated under a new ID is found through `route_aliases`.
 */

/** Joins a book's route IDs to the main routes they are now. */
const CURRENT_MAIN_ROUTE_JOIN = `
  LEFT JOIN route_aliases ON route_aliases.old_id = route_book_routes.route_id
  JOIN routes ON routes.id = coalesce(route_aliases.new_id, route_book_routes.route_id) AND routes.kind = 'route'`;

interface BookSummaryRow {
  slug: string;
  title: string;
  area: string;
  route_count: number;
  distance_m: number;
}

/** Published books in their browsing order, each with how many of its routes are still there and their length. */
export async function listPublishedBooks(): Promise<RouteBookSummary[]> {
  const { results } = await env.CORE_DB.prepare(
    `SELECT route_books.slug, route_books.title, route_books.area,
       count(book_routes.route_id) AS route_count, coalesce(sum(book_routes.distance_m), 0) AS distance_m
     FROM route_books
     LEFT JOIN (SELECT DISTINCT route_book_routes.book_id, routes.id AS route_id, routes.distance_m
                FROM route_book_routes ${CURRENT_MAIN_ROUTE_JOIN}) AS book_routes
       ON book_routes.book_id = route_books.id
     WHERE route_books.status = 'published'
     GROUP BY route_books.id
     ORDER BY route_books.position, route_books.title`,
  ).all<BookSummaryRow>();
  return results.map((row) => ({
    slug: row.slug,
    title: row.title,
    area: row.area,
    routeCount: row.route_count,
    distanceM: row.distance_m,
  }));
}

interface BookRow {
  slug: string;
  title: string;
  area: string;
  intro: string;
}

/** Each route once, at its first place in the book (a route and the ID it replaced can both be in a book). */
function withoutRepeatedRoutes(entries: RouteBookEntry[]): RouteBookEntry[] {
  const seen = new Set<string>();
  return entries.filter(({ route }) => {
    if (seen.has(route.slug)) return false;
    seen.add(route.slug);
    return true;
  });
}

/** A published book and its routes, in order. Null for a draft or an unknown slug. */
export async function findPublishedBook(slug: string): Promise<RouteBook | null> {
  const publishedBookId = "SELECT id FROM route_books WHERE slug = ?1 AND status = 'published'";
  const [bookResult, routesResult] = await env.CORE_DB.batch([
    env.CORE_DB.prepare(`SELECT slug, title, area, intro FROM route_books WHERE id = (${publishedBookId})`).bind(slug),
    env.CORE_DB.prepare(
      `SELECT ${ROUTE_SUMMARY_COLUMNS}, route_book_routes.note FROM route_book_routes ${CURRENT_MAIN_ROUTE_JOIN}
       WHERE route_book_routes.book_id = (${publishedBookId})
       ORDER BY route_book_routes.position`,
    ).bind(slug),
  ]);
  const book = (bookResult.results as BookRow[])[0];
  if (!book) return null;
  const routeRows = routesResult.results as (RouteSummaryRow & { note: string | null })[];
  const routes = await routeSummariesFrom(routeRows);
  const entries = routes.map((route, index) => ({ route, note: routeRows[index].note }));
  return { ...book, entries: withoutRepeatedRoutes(entries) };
}

/** The current slug of a published book that used to be at `oldSlug`, or null if none did. */
async function findCurrentBookSlugFor(oldSlug: string): Promise<string | null> {
  const row = await env.CORE_DB.prepare(
    `SELECT route_books.slug FROM route_book_slug_aliases
     JOIN route_books ON route_books.id = route_book_slug_aliases.book_id
     WHERE route_book_slug_aliases.old_slug = ? AND route_books.status = 'published'`,
  )
    .bind(oldSlug)
    .first<{ slug: string }>();
  return row?.slug ?? null;
}

/**
 * A permanent redirect to the book's page under its current slug, if `slug` is an old one, keeping the query string.
 * Cached only briefly, because an old slug can later be given to another book.
 */
export async function redirectFromOldBookSlug(request: Request, slug: string): Promise<Response | null> {
  const currentSlug = await findCurrentBookSlugFor(slug);
  if (!currentSlug) return null;
  const url = new URL(request.url);
  url.pathname = `/books/${currentSlug}`;
  return new Response(null, {
    status: 301,
    headers: { Location: url.href, "Cache-Control": ROUTE_DATA_CACHE_CONTROL },
  });
}
