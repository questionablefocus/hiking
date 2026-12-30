import { data, Form, redirect, useActionData, useLoaderData } from "react-router";

import {
  DANGER_BUTTON_CLASS_NAME,
  FormError,
  PRIMARY_BUTTON_CLASS_NAME,
  TextField,
} from "~/components/admin/admin-form";
import { AdminBookRoutes } from "~/components/admin/AdminBookRoutes";
import { AdminPage } from "~/components/admin/AdminPage";
import { TextLink } from "~/components/TextLink";
import { requireAdmin } from "~/lib/admin.server";
import {
  type AdminBook,
  BOOK_STATUSES,
  hasErrors,
  readRouteBookFields,
  ROUTE_BOOK_LIMITS,
} from "~/lib/route-books-admin";
import {
  bookIdFrom,
  deleteBook,
  findBookForAdmin,
  SlugTakenError,
  slugTaken,
  updateBook,
} from "~/lib/route-books-admin.server";

import type { Route } from "./+types/admin.book";

export function meta({ loaderData }: Route.MetaArgs): Route.MetaDescriptors {
  const title = loaderData ? `${loaderData.book.title} · Hiking admin` : "Hiking admin";
  return [{ title }, { name: "robots", content: "noindex, nofollow" }];
}

export async function loader({ context, params }: Route.LoaderArgs) {
  requireAdmin(context);
  const book = await findBookForAdmin(bookIdFrom(params));
  if (!book) throw data(null, { status: 404 });
  return { book };
}

async function saveBookFrom(bookId: number, form: FormData) {
  const { fields, errors } = readRouteBookFields(form);
  if (hasErrors(errors)) return data({ errors, fields }, { status: 400 });
  try {
    if (!(await updateBook(bookId, fields))) throw data(null, { status: 404 });
  } catch (error) {
    if (error instanceof SlugTakenError) return slugTaken(error, fields);
    throw error;
  }
  return redirect(`/admin/books/${bookId}`);
}

async function deleteBookIfConfirmed(bookId: number, form: FormData) {
  if (form.get("confirm") !== "yes") {
    return data({ errors: { delete: "Tick the box to confirm you want to delete this book." } }, { status: 400 });
  }
  await deleteBook(bookId);
  return redirect("/admin/books");
}

export async function action({ context, params, request }: Route.ActionArgs) {
  requireAdmin(context);
  const bookId = bookIdFrom(params);
  const form = await request.formData();
  if (form.get("intent") === "delete") return deleteBookIfConfirmed(bookId, form);
  return saveBookFrom(bookId, form);
}

type ActionResult = { errors: Record<string, string | undefined>; fields?: Partial<AdminBook> };

function StatusChoice({ status }: { status: AdminBook["status"] }) {
  return (
    <fieldset className="space-y-1">
      <legend className="font-semibold text-stone-900">Status</legend>
      {BOOK_STATUSES.map((choice) => (
        <label key={choice} className="flex min-h-11 items-center gap-2">
          <input type="radio" name="status" value={choice} defaultChecked={status === choice} />
          {choice === "draft" ? "Draft: only seen in the admin" : "Published: on /books for everyone"}
        </label>
      ))}
    </fieldset>
  );
}

function BookFieldsForm({ book, result }: { book: AdminBook; result?: ActionResult }) {
  const errors = result?.errors ?? {};
  const shown = { ...book, ...result?.fields };
  return (
    <Form method="post" className="space-y-4" aria-label="Book details">
      <input type="hidden" name="intent" value="save" />
      <TextField
        name="title"
        label="Title"
        required
        maxLength={ROUTE_BOOK_LIMITS.titleLength}
        defaultValue={shown.title}
        error={errors.title}
      />
      <TextField
        name="slug"
        label="Slug"
        hint="Its address: /books/<slug>. If you change it, the old address redirects to the new one."
        maxLength={ROUTE_BOOK_LIMITS.slugLength}
        defaultValue={shown.slug}
        error={errors.slug}
      />
      <TextField
        name="area"
        label="Area"
        maxLength={ROUTE_BOOK_LIMITS.areaLength}
        defaultValue={shown.area}
        error={errors.area}
      />
      <TextField
        name="intro"
        label="Intro"
        hint="Plain text. Leave a blank line between paragraphs."
        multiline
        maxLength={ROUTE_BOOK_LIMITS.introLength}
        defaultValue={shown.intro}
        error={errors.intro}
      />
      <StatusChoice status={shown.status ?? book.status} />
      <FormError error={errors.status} />
      <button type="submit" className={PRIMARY_BUTTON_CLASS_NAME}>
        Save
      </button>
    </Form>
  );
}

function DeleteBookForm({ error }: { error?: string }) {
  return (
    <section className="space-y-3 rounded-lg border border-red-200 p-4">
      <h3 className="text-lg font-semibold">Delete this book</h3>
      <Form method="post" className="space-y-3">
        <input type="hidden" name="intent" value="delete" />
        <label className="flex min-h-11 items-center gap-2">
          <input type="checkbox" name="confirm" value="yes" required />
          Yes, delete it and its list of routes. This can&apos;t be undone.
        </label>
        <FormError error={error} />
        <button type="submit" className={DANGER_BUTTON_CLASS_NAME}>
          Delete book
        </button>
      </Form>
    </section>
  );
}

export default function AdminRouteBook() {
  const { book } = useLoaderData<typeof loader>();
  const result = useActionData<ActionResult>();
  return (
    <AdminPage>
      <p>
        <TextLink href="/admin/books">← All route books</TextLink>
      </p>
      <h2 className="text-2xl font-bold">{book.title}</h2>
      {book.status === "published" && (
        <p className="text-sm">
          <TextLink href={`/books/${book.slug}`}>Public page</TextLink>
        </p>
      )}
      <BookFieldsForm book={book} result={result} />
      <AdminBookRoutes book={book} />
      <DeleteBookForm error={result?.errors.delete} />
    </AdminPage>
  );
}
