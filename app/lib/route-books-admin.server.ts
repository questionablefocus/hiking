import { env } from "cloudflare:workers";
import { data } from "react-router";

import { DATA_VERSION_CACHE_KEY } from "./data-version.server";
import { forgetCached } from "./edge-cache.server";
import type {
  AdminBook,
  AdminBookEntry,
  AdminBookListing,
  BookRouteProblem,
  BookStatus,
  MoveDirection,
  RouteBookFieldErrors,
  RouteBookFields,
} from "./route-books-admin";

/**
 * The admin's reads and writes of route books (`core.route_books`, docs/schema.md). Every book is visible here,
 * drafts included. Each write is one D1 batch, so it applies completely or not at all, and sets the book's
 * `updated_at`. Triggers count every write for the page cache's data version, and this data centre forgets its copy
 * of that version straight away, so the admin sees the change on the public pages at once.
 */

/** The book's number from an admin address (`/admin/books/:id`), or a 404 for anything else. */
export function bookIdFrom(params: { id: string }): number {
  const bookId = Number(params.id);
  if (!Number.isSafeInteger(bookId) || bookId <= 0) throw data(null, { status: 404 });
  return bookId;
}

/** A book's route IDs joined to the routes they are now, of any kind, so the admin can say what's wrong. */
const CURRENT_ROUTE_JOIN = `
  LEFT JOIN route_aliases ON route_aliases.old_id = route_book_routes.route_id
  LEFT JOIN routes ON routes.id = coalesce(route_aliases.new_id, route_book_routes.route_id)`;

const now = () => new Date().toISOString();

function problemOf(route: { kind: string | null }): BookRouteProblem | null {
  if (route.kind === null) return "gone";
  return route.kind === "route" ? null : "not-main-route";
}

export async function listBooksForAdmin(): Promise<AdminBookListing[]> {
  const { results } = await env.CORE_DB.prepare(
    `SELECT route_books.id, route_books.slug, route_books.title, route_books.area, route_books.status,
       count(route_book_routes.route_id) AS route_count,
       count(route_book_routes.route_id) - count(CASE WHEN routes.kind = 'route' THEN 1 END) AS problem_route_count
     FROM route_books
     LEFT JOIN route_book_routes ON route_book_routes.book_id = route_books.id ${CURRENT_ROUTE_JOIN}
     GROUP BY route_books.id
     ORDER BY route_books.position, route_books.title`,
  ).all<{
    id: number;
    slug: string;
    title: string;
    area: string;
    status: BookStatus;
    route_count: number;
    problem_route_count: number;
  }>();
  return results.map((row) => ({
    id: row.id,
    slug: row.slug,
    title: row.title,
    area: row.area,
    status: row.status,
    routeCount: row.route_count,
    problemRouteCount: row.problem_route_count,
  }));
}

interface AdminBookRow extends RouteBookFields {
  id: number;
  published_at: string | null;
  updated_at: string;
}

interface AdminEntryRow {
  route_id: string;
  note: string | null;
  slug: string | null;
  name: string | null;
  kind: string | null;
  distance_m: number | null;
}

function adminEntryFrom(row: AdminEntryRow): AdminBookEntry {
  const route =
    row.slug !== null && row.name !== null && row.distance_m !== null
      ? { slug: row.slug, name: row.name, distanceM: row.distance_m }
      : null;
  return { routeId: row.route_id, note: row.note, route, problem: problemOf(row) };
}

/** A book, draft or published, with every route it holds, each flagged if it can't be shown. Null if none. */
export async function findBookForAdmin(bookId: number): Promise<AdminBook | null> {
  const [bookResult, entriesResult] = await env.CORE_DB.batch([
    env.CORE_DB.prepare(
      "SELECT id, slug, title, area, intro, status, published_at, updated_at FROM route_books WHERE id = ?",
    ).bind(bookId),
    env.CORE_DB.prepare(
      `SELECT route_book_routes.route_id, route_book_routes.note,
         routes.slug, routes.name, routes.kind, routes.distance_m
       FROM route_book_routes ${CURRENT_ROUTE_JOIN}
       WHERE route_book_routes.book_id = ?
       ORDER BY route_book_routes.position`,
    ).bind(bookId),
  ]);
  const row = (bookResult.results as AdminBookRow[])[0];
  if (!row) return null;
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    area: row.area,
    intro: row.intro,
    status: row.status,
    publishedAt: row.published_at,
    updatedAt: row.updated_at,
    entries: (entriesResult.results as AdminEntryRow[]).map(adminEntryFrom),
  };
}

/** Runs one admin write as a single batch, then makes this data centre read the data version afresh. */
async function writeBatch(statements: D1PreparedStatement[]): Promise<D1Result[]> {
  const results = await env.CORE_DB.batch(statements);
  await forgetCached(DATA_VERSION_CACHE_KEY);
  return results;
}

export class SlugTakenError extends Error {
  constructor(slug: string) {
    super(`Another book already has the slug ${slug}.`);
  }
}

/** The form's answer when the slug typed belongs to another book: the error on the slug, and what was typed. */
export function slugTaken(error: SlugTakenError, fields: RouteBookFields) {
  const errors: RouteBookFieldErrors = { slug: error.message };
  return data({ errors, fields }, { status: 400 });
}

function isUniqueSlugViolation(error: unknown): boolean {
  return error instanceof Error && /UNIQUE constraint failed: route_books\.slug/.test(error.message);
}

/** Rethrows a clash on `route_books.slug` as a SlugTakenError the form can show. */
async function withSlugClashesReported<T>(slug: string, write: () => Promise<T>): Promise<T> {
  try {
    return await write();
  } catch (error) {
    if (isUniqueSlugViolation(error)) throw new SlugTakenError(slug);
    throw error;
  }
}

/** A slug now in use can't also be an old slug redirecting to another book. */
function forgetSlugAsAlias(slug: string): D1PreparedStatement {
  return env.CORE_DB.prepare("DELETE FROM route_book_slug_aliases WHERE old_slug = ?").bind(slug);
}

/** Adds a book at the end of the browsing order. Returns its ID. */
export async function createBook(fields: RouteBookFields): Promise<number> {
  const changedAt = now();
  const [, inserted] = await withSlugClashesReported(fields.slug, () =>
    writeBatch([
      forgetSlugAsAlias(fields.slug),
      env.CORE_DB.prepare(
        `INSERT INTO route_books (slug, title, area, intro, status, position, created_at, updated_at, published_at)
         VALUES (?1, ?2, ?3, ?4, ?5, (SELECT coalesce(max(position) + 1, 0) FROM route_books), ?6, ?6,
                 CASE WHEN ?5 = 'published' THEN ?6 END)
         RETURNING id`,
      ).bind(fields.slug, fields.title, fields.area, fields.intro, fields.status, changedAt),
    ]),
  );
  return (inserted.results as { id: number }[])[0].id;
}

/**
 * Saves a book's fields. A new slug keeps the old one redirecting to it. Publishing for the first time records when.
 * Returns false if there's no such book.
 */
export async function updateBook(bookId: number, fields: RouteBookFields): Promise<boolean> {
  const current = await env.CORE_DB.prepare("SELECT slug FROM route_books WHERE id = ?")
    .bind(bookId)
    .first<{ slug: string }>();
  if (!current) return false;
  const changedAt = now();
  const keepOldSlugRedirecting =
    current.slug === fields.slug
      ? []
      : [
          env.CORE_DB.prepare(
            `INSERT INTO route_book_slug_aliases (old_slug, book_id, created_at) VALUES (?, ?, ?)
             ON CONFLICT (old_slug) DO UPDATE SET book_id = excluded.book_id, created_at = excluded.created_at`,
          ).bind(current.slug, bookId, changedAt),
          forgetSlugAsAlias(fields.slug),
        ];
  await withSlugClashesReported(fields.slug, () =>
    writeBatch([
      ...keepOldSlugRedirecting,
      env.CORE_DB.prepare(
        `UPDATE route_books SET slug = ?1, title = ?2, area = ?3, intro = ?4, status = ?5, updated_at = ?6,
           published_at = CASE WHEN ?5 = 'published' THEN coalesce(published_at, ?6) ELSE published_at END
         WHERE id = ?7`,
      ).bind(fields.slug, fields.title, fields.area, fields.intro, fields.status, changedAt, bookId),
    ]),
  );
  return true;
}

/** Deletes a book, its routes and its old slugs. */
export async function deleteBook(bookId: number): Promise<void> {
  await writeBatch([env.CORE_DB.prepare("DELETE FROM route_books WHERE id = ?").bind(bookId)]);
}

/** The ids in their new order, with `id` swapped with its neighbour; unchanged if it's already at that end. */
function movedOne<T>(ids: T[], id: T, direction: MoveDirection): T[] {
  const from = ids.indexOf(id);
  const to = direction === "up" ? from - 1 : from + 1;
  if (from === -1 || to < 0 || to >= ids.length) return ids;
  const moved = [...ids];
  [moved[from], moved[to]] = [moved[to], moved[from]];
  return moved;
}

/** Moves a book one place up or down the browsing order on /books. */
export async function moveBook(bookId: number, direction: MoveDirection): Promise<void> {
  const { results } = await env.CORE_DB.prepare("SELECT id, position FROM route_books ORDER BY position, title").all<{
    id: number;
    position: number;
  }>();
  const newOrder = movedOne(
    results.map((row) => row.id),
    bookId,
    direction,
  );
  const changedAt = now();
  const repositioned = newOrder.flatMap((id, position) =>
    results.find((row) => row.id === id)?.position === position
      ? []
      : [
          env.CORE_DB.prepare("UPDATE route_books SET position = ?, updated_at = ? WHERE id = ?").bind(
            position,
            changedAt,
            id,
          ),
        ],
  );
  if (repositioned.length > 0) await writeBatch(repositioned);
}
