import { useEffect, useRef } from "react";

import { RouteListLink } from "~/components/RouteList";
import { useDistanceUnits } from "~/lib/distance-units";
import { bookFacts, bookTotalsOf, introParagraphs, type RouteBook, type RouteBookEntry } from "~/lib/route-books";

import { ElevationCredit } from "./ElevationCredit";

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

/** The route picked out on the map and in the list, and where it was picked: on the map's line or its list item. */
export interface RouteHighlight {
  slug: string;
  pickedOn: "map" | "list";
}

interface RouteHighlighting {
  highlight: RouteHighlight | null;
  /** Called with the slug of the route whose list item is pointed at or focused, and null when it no longer is. */
  onHighlight: (slug: string | null) => void;
}

/** Handles a pointer event only from a mouse: a tap on a touchscreen follows the link instead. */
function fromMouse(handle: () => void) {
  return (event: React.PointerEvent) => {
    if (event.pointerType === "mouse") handle();
  };
}

function BookRouteItem({
  entry: { route, note },
  isHighlighted,
  isPickedOnMap,
  onHighlight,
}: {
  entry: RouteBookEntry;
  isHighlighted: boolean;
  isPickedOnMap: boolean;
  onHighlight: RouteHighlighting["onHighlight"];
}) {
  const itemRef = useRef<HTMLLIElement>(null);
  // A route picked on the map is brought into view in the list (scrolling the panel, never the page).
  useEffect(() => {
    if (isPickedOnMap) itemRef.current?.scrollIntoView({ block: "nearest" });
  }, [isPickedOnMap]);

  return (
    // The item only follows its link's focus, and the mouse, to pick out its route: the link is what's interactive.
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
    <li
      ref={itemRef}
      data-highlighted={isHighlighted}
      onPointerEnter={fromMouse(() => onHighlight(route.slug))}
      onPointerLeave={fromMouse(() => onHighlight(null))}
      onFocus={() => onHighlight(route.slug)}
      onBlur={() => onHighlight(null)}
      className={
        isHighlighted
          ? "relative bg-orange-50 before:absolute before:inset-y-0 before:left-0 before:w-1 before:bg-orange-700"
          : undefined
      }
    >
      <RouteListLink route={route} walkingEstimate="days-or-hours" />
      {note && <p className="-mt-2 px-4 pb-3 text-sm text-stone-700">{note}</p>}
    </li>
  );
}

function BookRoutes({ entries, highlight, onHighlight }: { entries: RouteBookEntry[] } & RouteHighlighting) {
  return (
    <ol aria-label="Routes in this book" className="-mx-4 divide-y divide-stone-200">
      {entries.map((entry) => {
        const isHighlighted = highlight?.slug === entry.route.slug;
        return (
          <BookRouteItem
            key={entry.route.slug}
            entry={entry}
            isHighlighted={isHighlighted}
            isPickedOnMap={isHighlighted && highlight?.pickedOn === "map"}
            onHighlight={onHighlight}
          />
        );
      })}
    </ol>
  );
}

/**
 * A route book as readers see it: its title and totals, intro and routes, each route picked out as it's pointed at
 * here or on the map. The public page and the admin's preview.
 */
export function RouteBookContents({ book, highlight, onHighlight }: { book: RouteBook } & RouteHighlighting) {
  return (
    <>
      <BookHeading book={book} />
      <BookIntro intro={book.intro} />
      <BookRoutes entries={book.entries} highlight={highlight} onHighlight={onHighlight} />
      <ElevationCredit />
    </>
  );
}
