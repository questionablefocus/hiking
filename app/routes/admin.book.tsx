import { data, Form, redirect, useActionData, useLoaderData } from "react-router";

import {
  DANGER_BUTTON_CLASS_NAME,
  FormError,
  PRIMARY_BUTTON_CLASS_NAME,
  TextField,
} from "~/components/admin/admin-form";
import { AdminBookRoutes, type RouteSearch } from "~/components/admin/AdminBookRoutes";
import { AdminPage } from "~/components/admin/AdminPage";
import { TextLink } from "~/components/TextLink";
import { requireAdmin } from "~/lib/admin.server";
import {
  type AdminBook,
  BOOK_STATUSES,
  hasErrors,
  invalidBookForm,
  readRouteBookFields,
  readRouteNote,
  ROUTE_BOOK_LIMITS,
} from "~/lib/route-books-admin";
import {
  addRouteToBook,
  BookRoutesError,
  bookIdFrom,
  deleteBook,
  findBookForAdmin,
  moveRouteInBook,
  removeRouteFromBook,
  setRouteNote,
  SlugTakenError,
  updateBook,
} from "~/lib/route-books-admin.server";
import { listRoutes } from "~/lib/routes.server";

import type { Route } from "./+types/admin.book";

export function meta({ loaderData }: Route.MetaArgs): Route.MetaDescriptors {
  const title = loaderData ? `${loaderData.book.title} · Hiking admin` : "Hiking admin";
  return [{ title }, { name: "robots", content: "noindex, nofollow" }];
}

/** How many matching routes a search for routes to add shows. */
const ROUTE_SEARCH_LIMIT = 10;

/** Main routes whose names match `query`, with the app's route search, or none if nothing was typed. */
async function searchRoutes(query: string): Promise<RouteSearch> {
  return { query, results: query ? await listRoutes({ nameQuery: query, limit: ROUTE_SEARCH_LIMIT }) : [] };
}

export async function loader({ context, params, request }: Route.LoaderArgs) {
  requireAdmin(context);
  const query = new URL(request.url).searchParams.get("q")?.trim() ?? "";
  const [book, search] = await Promise.all([findBookForAdmin(bookIdFrom(params)), searchRoutes(query)]);
  if (!book) throw data(null, { status: 404 });
  return { book, search };
}

async function saveBookFrom(bookId: number, form: FormData) {
  const { fields, errors } = readRouteBookFields(form);
  if (hasErrors(errors)) return invalidBookForm(fields, errors);
  try {
    if (!(await updateBook(bookId, fields))) throw data(null, { status: 404 });
  } catch (error) {
    if (error instanceof SlugTakenError) return invalidBookForm(fields, { slug: error.message });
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

function routeIdIn(form: FormData): string {
  return String(form.get("routeId") ?? "");
}

async function saveRouteNote(bookId: number, form: FormData): Promise<void> {
  const { note, error } = readRouteNote(form);
  if (error) throw new BookRoutesError(error);
  await setRouteNote(bookId, routeIdIn(form), note);
}

/** The changes to a book's routes, by the form's `intent`. */
const ROUTE_CHANGES: Record<string, (bookId: number, form: FormData) => Promise<void>> = {
  "add-route": (bookId, form) => addRouteToBook(bookId, String(form.get("routeSlug") ?? "")),
  "remove-route": (bookId, form) => removeRouteFromBook(bookId, routeIdIn(form)),
  "move-route": (bookId, form) =>
    moveRouteInBook(bookId, routeIdIn(form), form.get("direction") === "up" ? "up" : "down"),
  "save-note": saveRouteNote,
};

/** The book's admin page, keeping the search for routes to add that it was showing. */
function bookPageKeepingSearch(bookId: number, request: Request): string {
  const query = new URL(request.url).searchParams.get("q");
  return `/admin/books/${bookId}${query ? `?${new URLSearchParams({ q: query })}` : ""}`;
}

/** Makes a change to the book's routes, then shows the page again (with its search), or says why it can't. */
async function changeBookRoutes(
  bookId: number,
  change: (typeof ROUTE_CHANGES)[string],
  form: FormData,
  request: Request,
) {
  try {
    await change(bookId, form);
  } catch (error) {
    if (error instanceof BookRoutesError) return data({ errors: { routes: error.message } }, { status: 400 });
    throw error;
  }
  return redirect(bookPageKeepingSearch(bookId, request));
}

export async function action({ context, params, request }: Route.ActionArgs) {
  requireAdmin(context);
  const bookId = bookIdFrom(params);
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");
  if (intent === "delete") return deleteBookIfConfirmed(bookId, form);
  if (Object.hasOwn(ROUTE_CHANGES, intent)) {
    return changeBookRoutes(bookId, ROUTE_CHANGES[intent], form, request);
  }
  if (intent === "save") return saveBookFrom(bookId, form);
  return data({ errors: { form: "Unknown action." } }, { status: 400 });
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
      <StatusChoice status={shown.status} />
      <FormError error={errors.status ?? errors.form} />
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
  const { book, search } = useLoaderData<typeof loader>();
  const result = useActionData<ActionResult>();
  return (
    <AdminPage>
      <p>
        <TextLink href="/admin/books">← All route books</TextLink>
      </p>
      <h2 className="text-2xl font-bold">{book.title}</h2>
      <p className="flex flex-wrap gap-x-4 text-sm">
        <TextLink href={`/admin/books/${book.id}/preview`}>Preview</TextLink>
        {book.status === "published" && <TextLink href={`/books/${book.slug}`}>Public page</TextLink>}
      </p>
      <BookFieldsForm
        key={result ? "invalid" : `${book.id}:${book.title}:${book.slug}:${book.area}:${book.intro}:${book.status}`}
        book={book}
        result={result}
      />
      <AdminBookRoutes book={book} search={search} error={result?.errors.routes} />
      <DeleteBookForm error={result?.errors.delete} />
    </AdminPage>
  );
}
