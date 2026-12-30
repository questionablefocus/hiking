import { data, useLoaderData } from "react-router";

import { AdminPage } from "~/components/admin/AdminPage";
import { RouteBookContents } from "~/components/RouteBookContents";
import { TextLink } from "~/components/TextLink";
import { requireAdmin } from "~/lib/admin.server";
import { bookIdFrom, findBookForAdmin } from "~/lib/route-books-admin.server";
import { findBookForPreview } from "~/lib/route-books.server";

import type { Route } from "./+types/admin.book-preview";

export function meta({ loaderData }: Route.MetaArgs): Route.MetaDescriptors {
  const title = loaderData ? `Preview: ${loaderData.book.title} · Hiking admin` : "Hiking admin";
  return [{ title }, { name: "robots", content: "noindex, nofollow" }];
}

export async function loader({ context, params }: Route.LoaderArgs) {
  requireAdmin(context);
  const bookId = bookIdFrom(params);
  const [book, adminBook] = await Promise.all([findBookForPreview(bookId), findBookForAdmin(bookId)]);
  if (!book || !adminBook) throw data(null, { status: 404 });
  const hiddenRouteCount = adminBook.entries.filter((entry) => entry.problem !== null).length;
  return { book, bookId, status: adminBook.status, hiddenRouteCount };
}

/** The book exactly as its public page shows it, draft or not, under a note saying it's a preview. */
export default function AdminRouteBookPreview() {
  const { book, bookId, status, hiddenRouteCount } = useLoaderData<typeof loader>();
  return (
    <AdminPage>
      <div role="note" className="space-y-1 rounded-md bg-amber-50 p-3 text-sm text-amber-900">
        <p className="font-semibold">
          {status === "draft" ? "Preview of a draft: only you can see it." : "Preview of a published book."}
        </p>
        {hiddenRouteCount > 0 && (
          <p>{`${hiddenRouteCount} of its routes can't be shown and are left out. See the book's routes to fix them.`}</p>
        )}
        <p>
          <TextLink href={`/admin/books/${bookId}`}>← Back to editing</TextLink>
        </p>
      </div>
      <RouteBookContents book={book} />
    </AdminPage>
  );
}
