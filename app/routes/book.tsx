import { data, useLoaderData } from "react-router";

import { AppHeader } from "~/components/AppHeader";
import { DataSourcesFooter } from "~/components/DataSourcesFooter";
import { ElevationCredit } from "~/components/ElevationCredit";
import { RouteListLink } from "~/components/RouteList";
import { TextLink } from "~/components/TextLink";
import { ROUTE_DATA_CACHE_CONTROL } from "~/lib/cache-control";
import { useDistanceUnits } from "~/lib/distance-units";
import { formatDistance } from "~/lib/format";
import { introParagraphs, type RouteBook, type RouteBookEntry, routeCountLabel } from "~/lib/route-books";
import { findPublishedBook, redirectFromOldBookSlug } from "~/lib/route-books.server";

import type { Route } from "./+types/book";

/** Search engines show about this much of a description. */
const DESCRIPTION_MAX_LENGTH = 160;

export async function loader({ params, request }: Route.LoaderArgs) {
  const book = await findPublishedBook(params.slug);
  if (!book) throw (await redirectFromOldBookSlug(request, params.slug)) ?? data(null, { status: 404 });
  return data(
    { book, pageUrl: new URL(`/books/${book.slug}`, request.url).href },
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
  const summary = `${routeCountLabel(book.entries.length)}${book.area ? ` in ${book.area}` : ""}, hand-picked.`;
  const text = firstParagraph ?? `${book.title}: ${summary}`;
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

function BookHeading({ book }: { book: RouteBook }) {
  const [units] = useDistanceUnits();
  const totalDistanceM = book.entries.reduce((total, { route }) => total + route.distanceM, 0);
  return (
    <header className="space-y-1">
      <h2 className="text-2xl font-bold text-stone-900">{book.title}</h2>
      <p className="text-sm text-stone-700">
        {[book.area, routeCountLabel(book.entries.length), formatDistance(totalDistanceM, units)]
          .filter(Boolean)
          .join(" · ")}
      </p>
    </header>
  );
}

/** The intro as plain text: a paragraph per blank-line-separated block, line breaks kept. Never HTML. */
function BookIntro({ intro }: { intro: string }) {
  return (
    <section aria-label="About this book" className="space-y-3 leading-relaxed">
      {introParagraphs(intro).map((paragraph, index) => (
        // oxlint-disable-next-line react/no-array-index-key -- the paragraphs are fixed text that never reorders
        <p key={index} className="whitespace-pre-line">
          {paragraph}
        </p>
      ))}
    </section>
  );
}

function BookRoutes({ entries }: { entries: RouteBookEntry[] }) {
  return (
    <ol aria-label="Routes in this book" className="-mx-4 divide-y divide-stone-200">
      {entries.map(({ route, note }) => (
        <li key={route.slug}>
          <RouteListLink route={route} walkingEstimate="days-or-hours" />
          {note && <p className="-mt-2 px-4 pb-3 text-sm text-stone-700">{note}</p>}
        </li>
      ))}
    </ol>
  );
}

export default function RouteBookPage() {
  const { book } = useLoaderData<typeof loader>();
  return (
    <div className="flex min-h-dvh flex-col">
      <AppHeader />
      <main className="mx-auto w-full max-w-2xl flex-1 space-y-5 p-4 text-stone-800">
        <p>
          <TextLink href="/books">← All route books</TextLink>
        </p>
        <BookHeading book={book} />
        <BookIntro intro={book.intro} />
        <BookRoutes entries={book.entries} />
        <ElevationCredit />
      </main>
      <DataSourcesFooter />
    </div>
  );
}
