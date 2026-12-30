import { HighlightableRouteItem, RouteListLink } from "~/components/RouteList";
import { useDistanceUnits } from "~/lib/distance-units";
import { bookFacts, bookTotalsOf, introParagraphs, type RouteBook, type RouteBookEntry } from "~/lib/route-books";
import type { RouteHighlighting } from "~/lib/use-route-highlight";

function BookHeading({ book }: { book: RouteBook }) {
  const [units] = useDistanceUnits();
  return (
    <header className="space-y-1">
      <h2 className="text-2xl font-bold text-stone-900">{book.title}</h2>
      <p className="text-sm text-stone-700">{bookFacts(bookTotalsOf(book), units)}</p>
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

function BookRouteItem({
  entry: { route, note },
  highlighting,
}: {
  entry: RouteBookEntry;
  highlighting: RouteHighlighting;
}) {
  return (
    <HighlightableRouteItem slug={route.slug} highlighting={highlighting}>
      <RouteListLink route={route} walkingEstimate="days-or-hours" />
      {note && <p className="-mt-2 px-4 pb-3 text-sm text-stone-700">{note}</p>}
    </HighlightableRouteItem>
  );
}

function BookRoutes({ entries, highlighting }: { entries: RouteBookEntry[]; highlighting: RouteHighlighting }) {
  return (
    <ol aria-label="Routes in this book" className="-mx-4 divide-y divide-stone-200">
      {entries.map((entry) => (
        <BookRouteItem key={entry.route.slug} entry={entry} highlighting={highlighting} />
      ))}
    </ol>
  );
}

/**
 * A route book as readers see it: its title and totals, intro and routes, each route picked out as it's pointed at
 * here or on the map. The public page and the admin's preview.
 */
export function RouteBookContents({ book, highlighting }: { book: RouteBook; highlighting: RouteHighlighting }) {
  return (
    <>
      <BookHeading book={book} />
      <BookIntro intro={book.intro} />
      <BookRoutes entries={book.entries} highlighting={highlighting} />
    </>
  );
}
