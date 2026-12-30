import { Link } from "react-router";

import type { AdminBook, AdminBookEntry, BookRouteProblem } from "~/lib/route-books-admin";

const PROBLEM_TEXT: Record<BookRouteProblem, string> = {
  gone: "No longer in the routes data: not shown on the public page.",
  "not-main-route": "Now a stage or variant, not a main route: not shown on the public page.",
};

function EntryText({ entry }: { entry: AdminBookEntry }) {
  return (
    <div className="min-w-0 flex-1">
      {entry.route ? (
        <Link to={`/routes/${entry.route.slug}`} className="font-semibold text-accent-700 underline">
          {entry.route.name}
        </Link>
      ) : (
        <span className="font-semibold text-stone-900">{entry.routeId}</span>
      )}
      {entry.note && <p className="text-sm text-stone-700">{entry.note}</p>}
      {entry.problem && <p className="text-sm font-medium text-red-700">{PROBLEM_TEXT[entry.problem]}</p>}
    </div>
  );
}

/** The book's routes in order, each flagged if the public page can't show it. */
export function AdminBookRoutes({ book }: { book: AdminBook }) {
  return (
    <section className="space-y-3">
      <h3 className="text-lg font-semibold">{`Routes (${book.entries.length})`}</h3>
      {book.entries.length === 0 ? (
        <p className="text-sm text-stone-700">No routes yet.</p>
      ) : (
        <ol aria-label="Routes in this book" className="divide-y divide-stone-200">
          {book.entries.map((entry) => (
            <li key={entry.routeId} className="flex items-start gap-3 py-3">
              <EntryText entry={entry} />
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
