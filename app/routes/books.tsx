import { data, Link, useLoaderData } from "react-router";

import { AppHeader } from "~/components/AppHeader";
import { DataSourcesFooter } from "~/components/DataSourcesFooter";
import { TextLink } from "~/components/TextLink";
import { ROUTE_DATA_CACHE_CONTROL } from "~/lib/cache-control";
import { useDistanceUnits } from "~/lib/distance-units";
import { formatDistance } from "~/lib/format";
import { routeCountLabel, type RouteBookSummary } from "~/lib/route-books";
import { listPublishedBooks } from "~/lib/route-books.server";

import type { Route } from "./+types/books";

export function meta(): Route.MetaDescriptors {
  return [
    { title: "Route books · Hiking" },
    { name: "description", content: "Hand-picked collections of official hiking routes, by area." },
  ];
}

export async function loader() {
  const books = await listPublishedBooks();
  return data({ books }, { headers: { "Cache-Control": ROUTE_DATA_CACHE_CONTROL } });
}

export function headers({ loaderHeaders }: Route.HeadersArgs): Headers {
  return loaderHeaders;
}

function BookListLink({ book }: { book: RouteBookSummary }) {
  const [units] = useDistanceUnits();
  const facts = [book.area, routeCountLabel(book.routeCount), formatDistance(book.distanceM, units)];
  return (
    <Link
      to={`/books/${book.slug}`}
      className="block px-4 py-3 hover:bg-stone-50 focus-visible:bg-stone-50 focus-visible:outline-none"
    >
      <span className="block font-semibold text-stone-900">{book.title}</span>
      <span className="block text-sm text-stone-700">{facts.filter(Boolean).join(" · ")}</span>
    </Link>
  );
}

export default function RouteBooks() {
  const { books } = useLoaderData<typeof loader>();
  return (
    <div className="flex min-h-dvh flex-col">
      <AppHeader />
      <main className="mx-auto w-full max-w-2xl flex-1 space-y-4 p-4 text-stone-800">
        <p>
          <TextLink href="/">← Back to the map</TextLink>
        </p>
        <h2 className="text-2xl font-bold text-stone-900">Route books</h2>
        <p>Hand-picked collections of routes, to find something to walk near home or wherever you&apos;re going.</p>
        {books.length === 0 ? (
          <p>There are no route books yet.</p>
        ) : (
          <ul aria-label="Route books" className="-mx-4 divide-y divide-stone-200">
            {books.map((book) => (
              <li key={book.slug}>
                <BookListLink book={book} />
              </li>
            ))}
          </ul>
        )}
      </main>
      <DataSourcesFooter />
    </div>
  );
}
