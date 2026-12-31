import { Form, Link } from "react-router";

import { INPUT_CLASS_NAME } from "~/components/form-styles";
import { useDistanceUnits } from "~/lib/distance-units";
import { formatDistance } from "~/lib/format";
import {
  type AdminBook,
  type AdminBookEntry,
  type BookRouteProblem,
  type MoveDirection,
  ROUTE_BOOK_LIMITS,
} from "~/lib/route-books-admin";
import type { RouteSummary } from "~/lib/route-data";

import { FormError, SECONDARY_BUTTON_CLASS_NAME } from "./admin-form";

const PROBLEM_TEXT: Record<BookRouteProblem, string> = {
  gone: "No longer in the routes data: not shown on the public page.",
  "not-main-route": "Now a stage or variant, not a main route: not shown on the public page.",
};

/** A button that posts one change to a route already in the book. */
function RouteChangeButton({
  intent,
  routeId,
  label,
  children,
  direction,
  disabled,
}: {
  intent: "remove-route" | "move-route";
  routeId: string;
  label: string;
  children: React.ReactNode;
  direction?: MoveDirection;
  disabled?: boolean;
}) {
  return (
    <Form method="post">
      <input type="hidden" name="intent" value={intent} />
      <input type="hidden" name="routeId" value={routeId} />
      {direction && <input type="hidden" name="direction" value={direction} />}
      <button type="submit" aria-label={label} disabled={disabled} className={SECONDARY_BUTTON_CLASS_NAME}>
        {children}
      </button>
    </Form>
  );
}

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
      {entry.problem && <p className="text-sm font-medium text-red-700">{PROBLEM_TEXT[entry.problem]}</p>}
    </div>
  );
}

function NoteForm({ entry }: { entry: AdminBookEntry }) {
  const inputId = `note-${entry.routeId}`;
  return (
    <Form method="post" className="flex items-end gap-2">
      <input type="hidden" name="intent" value="save-note" />
      <input type="hidden" name="routeId" value={entry.routeId} />
      <div className="flex-1">
        <label htmlFor={inputId} className="text-sm text-stone-700">
          Note
        </label>
        <input
          key={entry.note ?? ""}
          id={inputId}
          name="note"
          type="text"
          defaultValue={entry.note ?? ""}
          maxLength={ROUTE_BOOK_LIMITS.noteLength}
          className={INPUT_CLASS_NAME}
        />
      </div>
      <button type="submit" className={SECONDARY_BUTTON_CLASS_NAME}>
        Save note
      </button>
    </Form>
  );
}

function EntryRow({ entry, isFirst, isLast }: { entry: AdminBookEntry; isFirst: boolean; isLast: boolean }) {
  const name = entry.route?.name ?? entry.routeId;
  return (
    <li className="space-y-2 py-3">
      <div className="flex items-start gap-2">
        <EntryText entry={entry} />
        <RouteChangeButton
          intent="move-route"
          routeId={entry.routeId}
          direction="up"
          disabled={isFirst}
          label={`Move ${name} up`}
        >
          ↑
        </RouteChangeButton>
        <RouteChangeButton
          intent="move-route"
          routeId={entry.routeId}
          direction="down"
          disabled={isLast}
          label={`Move ${name} down`}
        >
          ↓
        </RouteChangeButton>
        <RouteChangeButton intent="remove-route" routeId={entry.routeId} label={`Remove ${name}`}>
          Remove
        </RouteChangeButton>
      </div>
      <NoteForm entry={entry} />
    </li>
  );
}

function RouteSearchResults({ results, book }: { results: RouteSummary[]; book: AdminBook }) {
  const [units] = useDistanceUnits();
  const slugsInBook = new Set(book.entries.map((entry) => entry.route?.slug));
  if (results.length === 0) return <p className="text-sm text-stone-700">No main routes match.</p>;
  return (
    <ul aria-label="Matching routes" className="divide-y divide-stone-200">
      {results.map((route) => (
        <li key={route.slug} className="flex items-center gap-2 py-2">
          <span className="min-w-0 flex-1">
            <span className="font-semibold">{route.name}</span>{" "}
            <span className="text-sm text-stone-700">{formatDistance(route.distanceM, units)}</span>
          </span>
          {slugsInBook.has(route.slug) ? (
            <span className="text-sm text-stone-600">In this book</span>
          ) : (
            <Form method="post">
              <input type="hidden" name="intent" value="add-route" />
              <input type="hidden" name="routeSlug" value={route.slug} />
              <button type="submit" aria-label={`Add ${route.name}`} className={SECONDARY_BUTTON_CLASS_NAME}>
                Add
              </button>
            </Form>
          )}
        </li>
      ))}
    </ul>
  );
}

function AddRoutes({ book, search }: { book: AdminBook; search: RouteSearch }) {
  return (
    <div className="space-y-2 rounded-lg border border-stone-200 p-3">
      <search>
        <Form method="get" className="flex items-end gap-2">
          <div className="flex-1">
            <label htmlFor="route-search" className="font-semibold">
              Add a route
            </label>
            <input
              key={search.query}
              id="route-search"
              name="q"
              type="search"
              defaultValue={search.query}
              placeholder="Search route names"
              className={INPUT_CLASS_NAME}
            />
          </div>
          <button type="submit" className={SECONDARY_BUTTON_CLASS_NAME}>
            Search
          </button>
        </Form>
      </search>
      {search.query && <RouteSearchResults results={search.results} book={book} />}
    </div>
  );
}

/** Main routes matching a name search, to add to the book. */
export interface RouteSearch {
  query: string;
  results: RouteSummary[];
}

/** The book's routes in order, each flagged if the public page can't show it, and the controls to change them. */
export function AdminBookRoutes({ book, search, error }: { book: AdminBook; search: RouteSearch; error?: string }) {
  return (
    <section className="space-y-3">
      <h3 className="text-lg font-semibold">{`Routes (${book.entries.length} of at most ${ROUTE_BOOK_LIMITS.routesPerBook})`}</h3>
      <FormError error={error} />
      {book.entries.length === 0 ? (
        <p className="text-sm text-stone-700">No routes yet.</p>
      ) : (
        <ol aria-label="Routes in this book" className="divide-y divide-stone-200">
          {book.entries.map((entry, index) => (
            <EntryRow
              key={entry.routeId}
              entry={entry}
              isFirst={index === 0}
              isLast={index === book.entries.length - 1}
            />
          ))}
        </ol>
      )}
      <AddRoutes book={book} search={search} />
    </section>
  );
}
