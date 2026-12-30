import { data, useLoaderData } from "react-router";

import { AppHeader } from "~/components/AppHeader";
import { RouteBookMapPage } from "~/components/RouteBookMapPage";
import { TextLink } from "~/components/TextLink";
import { ROUTE_DATA_CACHE_CONTROL } from "~/lib/cache-control";
import { bookFacts, bookTotalsOf, introParagraphs, type RouteBook } from "~/lib/route-books";
import { findPublishedBook, redirectFromOldBookSlug } from "~/lib/route-books.server";
import { currentOverviewLinesFile } from "~/lib/route-overview.server";

import type { Route } from "./+types/book";

/** Search engines show about this much of a description. */
const DESCRIPTION_MAX_LENGTH = 160;

/** The book, and the overview's lines file its map draws the routes from (read from R2, not D1). */
export async function loader({ params, request }: Route.LoaderArgs) {
  const [book, overviewLinesFile] = await Promise.all([findPublishedBook(params.slug), currentOverviewLinesFile()]);
  if (!book) throw (await redirectFromOldBookSlug(request, params.slug)) ?? data(null, { status: 404 });
  return data(
    { book, overviewLinesFile, pageUrl: new URL(`/books/${book.slug}`, request.url).href },
    { headers: { "Cache-Control": ROUTE_DATA_CACHE_CONTROL } },
  );
}

/** Only a published book is cacheable; a 404 might be a draft about to be published. */
export function headers({ loaderHeaders }: Route.HeadersArgs): Headers {
  return loaderHeaders;
}

/** The intro's first paragraph, shortened at a word to fit, or a line about the book's routes if it has no intro. */
function shareDescription(book: RouteBook): string {
  const [firstParagraph] = introParagraphs(book.intro);
  const text = firstParagraph ?? `${book.title}: hand-picked hiking routes (${bookFacts(bookTotalsOf(book), "km")}).`;
  if (text.length <= DESCRIPTION_MAX_LENGTH) return text;
  return `${text.slice(0, DESCRIPTION_MAX_LENGTH - 1).replace(/\s+\S*$/, "")}…`;
}

export function meta({ loaderData }: Route.MetaArgs): Route.MetaDescriptors {
  if (!loaderData) return [{ title: "Route book not found · Hiking" }];
  const { book, pageUrl } = loaderData;
  const description = shareDescription(book);
  return [
    { title: `${book.title} · Hiking` },
    { name: "description", content: description },
    { property: "og:type", content: "website" },
    { property: "og:site_name", content: "Hiking" },
    { property: "og:title", content: book.title },
    { property: "og:description", content: description },
    { property: "og:url", content: pageUrl },
    { tagName: "link", rel: "canonical", href: pageUrl },
  ];
}

export default function RouteBookPage() {
  const { book, overviewLinesFile } = useLoaderData<typeof loader>();
  return (
    <RouteBookMapPage
      book={book}
      overviewLinesFile={overviewLinesFile}
      header={<AppHeader />}
      aboveBook={
        <p>
          <TextLink href="/books">← All route books</TextLink>
        </p>
      }
    />
  );
}
