import { env } from "cloudflare:workers";

export interface BookFixture {
  slug: string;
  title: string;
  area?: string;
  intro?: string;
  status?: "draft" | "published";
  position?: number;
  updatedAt?: string;
  routes?: { id: string; note?: string }[];
}

/** Adds a route book with its routes, in the order given, as the admin would. Returns its ID. */
export async function insertBook(book: BookFixture): Promise<number> {
  const updatedAt = book.updatedAt ?? "2026-12-30T12:00:00.000Z";
  const inserted = await env.CORE_DB.prepare(
    `INSERT INTO route_books (slug, title, area, intro, status, position, created_at, updated_at, published_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
  )
    .bind(
      book.slug,
      book.title,
      book.area ?? "",
      book.intro ?? "",
      book.status ?? "published",
      book.position ?? 0,
      updatedAt,
      updatedAt,
      book.status === "draft" ? null : updatedAt,
    )
    .first<{ id: number }>();
  const bookId = inserted!.id;
  const routes = book.routes ?? [];
  if (routes.length > 0) {
    await env.CORE_DB.batch(
      routes.map((route, position) =>
        env.CORE_DB.prepare(
          "INSERT INTO route_book_routes (book_id, route_id, position, note) VALUES (?, ?, ?, ?)",
        ).bind(bookId, route.id, position, route.note ?? null),
      ),
    );
  }
  return bookId;
}
