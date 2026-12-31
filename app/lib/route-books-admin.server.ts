import { env } from "cloudflare:workers";
import { data } from "react-router";

import { DATA_VERSION_CACHE_KEY } from "./data-version.server";
import { forgetCached } from "./edge-cache.server";
import {
  type AdminBook,
  type AdminBookEntry,
  type AdminBookListing,
  type BookRouteProblem,
  type BookStatus,
  type MoveDirection,
  ROUTE_BOOK_LIMITS,
  type RouteBookFields,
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
       count(DISTINCT coalesce(route_aliases.new_id, route_book_routes.route_id)) AS route_count,
       count(DISTINCT CASE WHEN routes.kind IS NULL OR routes.kind != 'route'
                           THEN coalesce(route_aliases.new_id, route_book_routes.route_id) END) AS problem_route_count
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

/** Deletes a book, its routes and its old slugs. Throws 404 if there's no such book. */
export async function deleteBook(bookId: number): Promise<void> {
  const [deleted] = await env.CORE_DB.batch([env.CORE_DB.prepare("DELETE FROM route_books WHERE id = ?").bind(bookId)]);
  if (deleted.meta.changes === 0) throw data(null, { status: 404 });
  await forgetCached(DATA_VERSION_CACHE_KEY);
}

interface Positioned<Key> {
  key: Key;
  position: number;
}

/**
 * The new positions of the items whose position changes when `key` swaps places with its neighbour above or below:
 * none if it's already at that end. Positions come out as 0, 1, 2…, closing any gaps deletions left.
 */
function positionChanges<Key>(items: Positioned<Key>[], key: Key, direction: MoveDirection): Positioned<Key>[] {
  const order = items.map((item) => item.key);
  const from = order.indexOf(key);
  const to = direction === "up" ? from - 1 : from + 1;
  if (from === -1 || to < 0 || to >= order.length) return [];
  [order[from], order[to]] = [order[to], order[from]];
  const positionOf = new Map(items.map((item) => [item.key, item.position]));
  return order.flatMap((itemKey, position) =>
    positionOf.get(itemKey) === position ? [] : [{ key: itemKey, position }],
  );
}

/** Moves a book one place up or down the browsing order on /books. */
export async function moveBook(bookId: number, direction: MoveDirection): Promise<void> {
  const { results } = await env.CORE_DB.prepare(
    "SELECT id AS key, position FROM route_books ORDER BY position, title",
  ).all<Positioned<number>>();
  const changedAt = now();
  const changes = positionChanges(results, bookId, direction);
  if (changes.length === 0) return;
  await writeBatch(
    changes.map(({ key, position }) =>
      env.CORE_DB.prepare("UPDATE route_books SET position = ?, updated_at = ? WHERE id = ?").bind(
        position,
        changedAt,
        key,
      ),
    ),
  );
}

/** A change to a book's routes that can't be made, with why, for the admin to read. */
export class BookRoutesError extends Error {}

function touchBook(bookId: number, changedAt: string): D1PreparedStatement {
  return env.CORE_DB.prepare("UPDATE route_books SET updated_at = ? WHERE id = ?").bind(changedAt, bookId);
}

async function requireBookExists(bookId: number): Promise<void> {
  const exists = await env.CORE_DB.prepare("SELECT 1 AS found FROM route_books WHERE id = ?").bind(bookId).first();
  if (!exists) throw data(null, { status: 404 });
}

function isUniqueBookRouteViolation(error: unknown): boolean {
  return error instanceof Error && /UNIQUE constraint failed: route_book_routes/.test(error.message);
}

/** Adds a main route (by its slug, as search finds it) to the end of a book, if it isn't in it and there's room. */
export async function addRouteToBook(bookId: number, routeSlug: string): Promise<void> {
  const route = await env.CORE_DB.prepare("SELECT id, name FROM routes WHERE slug = ? AND kind = 'route'")
    .bind(routeSlug)
    .first<{ id: string; name: string }>();
  if (!route) throw new BookRoutesError("That route isn't a main route in the routes data.");
  const contents = await env.CORE_DB.prepare(
    `SELECT EXISTS (SELECT 1 FROM route_books WHERE id = ?2) AS book_exists,
       count(*) AS routes,
       coalesce(max(coalesce(route_aliases.new_id, route_book_routes.route_id) = ?1), 0) AS has_route
     FROM route_book_routes
     LEFT JOIN route_aliases ON route_aliases.old_id = route_book_routes.route_id
     WHERE route_book_routes.book_id = ?2`,
  )
    .bind(route.id, bookId)
    .first<{ book_exists: number; routes: number; has_route: number }>();
  if (!contents?.book_exists) throw new BookRoutesError("There's no such book.");
  if (contents.has_route) throw new BookRoutesError(`${route.name} is already in this book.`);
  if (contents.routes >= ROUTE_BOOK_LIMITS.routesPerBook) {
    throw new BookRoutesError(`A book can have at most ${ROUTE_BOOK_LIMITS.routesPerBook} routes.`);
  }
  const changedAt = now();
  try {
    await writeBatch([
      env.CORE_DB.prepare(
        `INSERT INTO route_book_routes (book_id, route_id, position)
         VALUES (?1, ?2, (SELECT coalesce(max(position) + 1, 0) FROM route_book_routes WHERE book_id = ?1))`,
      ).bind(bookId, route.id),
      touchBook(bookId, changedAt),
    ]);
  } catch (error) {
    if (isUniqueBookRouteViolation(error)) throw new BookRoutesError(`${route.name} is already in this book.`);
    throw error;
  }
}

export async function removeRouteFromBook(bookId: number, routeId: string): Promise<void> {
  await requireBookExists(bookId);
  await writeBatch([
    env.CORE_DB.prepare("DELETE FROM route_book_routes WHERE book_id = ? AND route_id = ?").bind(bookId, routeId),
    touchBook(bookId, now()),
  ]);
}

/** Moves a route one place up or down its book. */
export async function moveRouteInBook(bookId: number, routeId: string, direction: MoveDirection): Promise<void> {
  await requireBookExists(bookId);
  const { results } = await env.CORE_DB.prepare(
    "SELECT route_id AS key, position FROM route_book_routes WHERE book_id = ? ORDER BY position",
  )
    .bind(bookId)
    .all<Positioned<string>>();
  const changes = positionChanges(results, routeId, direction);
  if (changes.length === 0) return;
  await writeBatch([
    ...changes.map(({ key, position }) =>
      env.CORE_DB.prepare("UPDATE route_book_routes SET position = ? WHERE book_id = ? AND route_id = ?").bind(
        position,
        bookId,
        key,
      ),
    ),
    touchBook(bookId, now()),
  ]);
}

export async function setRouteNote(bookId: number, routeId: string, note: string | null): Promise<void> {
  await requireBookExists(bookId);
  await writeBatch([
    env.CORE_DB.prepare("UPDATE route_book_routes SET note = ? WHERE book_id = ? AND route_id = ?").bind(
      note,
      bookId,
      routeId,
    ),
    touchBook(bookId, now()),
  ]);
}
