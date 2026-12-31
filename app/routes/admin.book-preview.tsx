import { data, useLoaderData } from "react-router";

import { AdminHeader } from "~/components/admin/AdminPage";
import { RouteBookMapPage } from "~/components/RouteBookMapPage";
import { TextLink } from "~/components/TextLink";
import { requireAdmin } from "~/lib/admin.server";
import { bookIdFrom } from "~/lib/route-books-admin.server";
import { findBookForPreview } from "~/lib/route-books.server";

import type { Route } from "./+types/admin.book-preview";

export function meta({ loaderData }: Route.MetaArgs): Route.MetaDescriptors {
  const title = loaderData ? `Preview: ${loaderData.book.title} · Hiking admin` : "Hiking admin";
  return [{ title }, { name: "robots", content: "noindex, nofollow" }];
}

export async function loader({ context, params }: Route.LoaderArgs) {
  requireAdmin(context);
  const bookId = bookIdFrom(params);
  const preview = await findBookForPreview(bookId);
  if (!preview) throw data(null, { status: 404 });
  return { ...preview, bookId };
}

function PreviewNote({
  bookId,
  status,
  hiddenRouteCount,
}: Pick<Route.ComponentProps["loaderData"], "bookId" | "status" | "hiddenRouteCount">) {
  return (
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
  );
}

/** The book exactly as its public page shows it, map and all, draft or not, under a note saying it's a preview. */
export default function AdminRouteBookPreview() {
  const { book, bookId, status, hiddenRouteCount, overviewLinesFile } = useLoaderData<typeof loader>();
  return (
    <RouteBookMapPage
      book={book}
      overviewLinesFile={overviewLinesFile}
      header={<AdminHeader />}
      aboveBook={<PreviewNote bookId={bookId} status={status} hiddenRouteCount={hiddenRouteCount} />}
    />
  );
}
