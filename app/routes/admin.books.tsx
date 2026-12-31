import { data, Form, Link, redirect, useActionData, useLoaderData } from "react-router";

import { PRIMARY_BUTTON_CLASS_NAME, SECONDARY_BUTTON_CLASS_NAME, TextField } from "~/components/admin/admin-form";
import { AdminPage } from "~/components/admin/AdminPage";
import { TextLink } from "~/components/TextLink";
import { requireAdmin } from "~/lib/admin.server";
import {
  type AdminBookListing,
  hasErrors,
  invalidBookForm,
  type MoveDirection,
  readRouteBookFields,
  ROUTE_BOOK_LIMITS,
} from "~/lib/route-books-admin";
import { createBook, listBooksForAdmin, moveBook, SlugTakenError } from "~/lib/route-books-admin.server";

import type { Route } from "./+types/admin.books";

export function meta(): Route.MetaDescriptors {
  return [{ title: "Route books · Hiking admin" }, { name: "robots", content: "noindex, nofollow" }];
}

export async function loader({ context }: Route.LoaderArgs) {
  requireAdmin(context);
  return { books: await listBooksForAdmin() };
}

/** Adds a draft book from the title, slug and area typed, then opens it for editing. */
async function createBookFrom(form: FormData) {
  const { fields, errors } = readRouteBookFields(form);
  if (hasErrors(errors)) return invalidBookForm(fields, errors);
  try {
    const bookId = await createBook({ ...fields, status: "draft" });
    return redirect(`/admin/books/${bookId}`);
  } catch (error) {
    if (error instanceof SlugTakenError) return invalidBookForm(fields, { slug: error.message });
    throw error;
  }
}

export async function action({ context, request }: Route.ActionArgs) {
  requireAdmin(context);
  const form = await request.formData();
  const intent = form.get("intent");
  if (intent === "move") {
    const rawBookId = String(form.get("bookId") ?? "").trim();
    const bookId = Number(rawBookId);
    const direction = form.get("direction");
    if (
      rawBookId === "" ||
      !Number.isSafeInteger(bookId) ||
      bookId <= 0 ||
      (direction !== "up" && direction !== "down")
    ) {
      throw data(null, { status: 400 });
    }
    await moveBook(bookId, direction);
    return redirect("/admin/books");
  }
  if (intent === "create") return createBookFrom(form);
  throw data(null, { status: 400 });
}

const STATUS_BADGE_CLASS_NAME = {
  draft: "bg-amber-100 text-amber-900",
  published: "bg-green-100 text-green-900",
} as const;

function MoveButton({
  book,
  direction,
  disabled,
}: {
  book: AdminBookListing;
  direction: MoveDirection;
  disabled: boolean;
}) {
  return (
    <Form method="post">
      <input type="hidden" name="intent" value="move" />
      <input type="hidden" name="bookId" value={book.id} />
      <button
        type="submit"
        name="direction"
        value={direction}
        disabled={disabled}
        aria-label={`Move ${book.title} ${direction}`}
        className={SECONDARY_BUTTON_CLASS_NAME}
      >
        {direction === "up" ? "↑" : "↓"}
      </button>
    </Form>
  );
}

function BookRow({ book, isFirst, isLast }: { book: AdminBookListing; isFirst: boolean; isLast: boolean }) {
  return (
    <li className="flex items-center gap-3 py-3">
      <div className="min-w-0 flex-1">
        <Link to={`/admin/books/${book.id}`} className="font-semibold text-accent-700 underline underline-offset-2">
          {book.title}
        </Link>
        <p className="text-sm text-stone-700">
          <span className={`mr-2 rounded px-1.5 py-0.5 text-xs font-semibold ${STATUS_BADGE_CLASS_NAME[book.status]}`}>
            {book.status === "draft" ? "Draft" : "Published"}
          </span>{" "}
          {[book.area, `${book.routeCount} ${book.routeCount === 1 ? "route" : "routes"}`].filter(Boolean).join(" · ")}
        </p>
        {book.problemRouteCount > 0 && (
          <p className="text-sm font-medium text-red-700">
            {`${book.problemRouteCount} ${book.problemRouteCount === 1 ? "route" : "routes"} can't be shown publicly`}
          </p>
        )}
      </div>
      <MoveButton book={book} direction="up" disabled={isFirst} />
      <MoveButton book={book} direction="down" disabled={isLast} />
    </li>
  );
}

function NewBookForm() {
  const result = useActionData<typeof action>();
  const errors = result?.errors ?? {};
  return (
    <section className="space-y-3 rounded-lg border border-stone-200 p-4">
      <h3 className="text-lg font-semibold">New book</h3>
      <Form method="post" className="space-y-3">
        <input type="hidden" name="intent" value="create" />
        <TextField
          name="title"
          label="Title"
          required
          maxLength={ROUTE_BOOK_LIMITS.titleLength}
          defaultValue={result?.fields.title}
          error={errors.title}
        />
        <TextField
          name="slug"
          label="Slug"
          hint="Its address: /books/<slug>. Leave empty to make one from the title."
          maxLength={ROUTE_BOOK_LIMITS.slugLength}
          defaultValue={result?.fields.slug}
          error={errors.slug}
        />
        <TextField
          name="area"
          label="Area"
          hint="E.g. England, or Spain and Portugal."
          maxLength={ROUTE_BOOK_LIMITS.areaLength}
          defaultValue={result?.fields.area}
          error={errors.area}
        />
        <button type="submit" className={PRIMARY_BUTTON_CLASS_NAME}>
          Create a draft
        </button>
      </Form>
    </section>
  );
}

export default function AdminRouteBooks() {
  const { books } = useLoaderData<typeof loader>();
  return (
    <AdminPage>
      <p>
        <TextLink href="/admin">← Admin</TextLink>
      </p>
      <h2 className="text-2xl font-bold">Route books</h2>
      <p className="text-sm text-stone-700">
        Published books are listed on <TextLink href="/books">/books</TextLink> in this order. Drafts are only seen
        here.
      </p>
      {books.length === 0 ? (
        <p>No books yet.</p>
      ) : (
        <ol aria-label="Route books" className="divide-y divide-stone-200">
          {books.map((book, index) => (
            <BookRow key={book.id} book={book} isFirst={index === 0} isLast={index === books.length - 1} />
          ))}
        </ol>
      )}
      <NewBookForm />
    </AdminPage>
  );
}
