import { useMemo } from "react";

import type { RouteBook } from "~/lib/route-books";
import { boundingBoxAround } from "~/lib/route-data";
import { useOverviewLinesOf } from "~/lib/use-overview-lines";
import { useRouteHighlight } from "~/lib/use-route-highlight";

import { HikingMap } from "./HikingMap";
import { MapPageShell } from "./MapPageShell";
import { RouteBookContents } from "./RouteBookContents";

/**
 * A route book as a map page: the book in the route panel, and its routes on the map, drawn from the browsing
 * overview's lines file (no database reads, and no request per route). Pointing at a route in the list or on the map
 * picks it out in both (useRouteHighlight). Without the lines file the map is empty and the list works as ever.
 */
export function RouteBookMapPage({
  book,
  overviewLinesFile,
  header,
  aboveBook,
}: {
  book: RouteBook;
  /** The browsing overview's lines file, or null if there's no overview yet. */
  overviewLinesFile: string | null;
  /** The site's header, or the admin's. */
  header: React.ReactNode;
  /** Shown above the book in the panel, such as a link back to every book. */
  aboveBook: React.ReactNode;
}) {
  const routes = useMemo(() => book.entries.map((entry) => entry.route), [book]);
  const routeLines = useOverviewLinesOf(overviewLinesFile, routes);
  const bookBounds = useMemo(() => boundingBoxAround(routes.map((route) => route.bbox)), [routes]);
  const { listHighlighting, mapHighlighting } = useRouteHighlight();

  return (
    <MapPageShell
      header={header}
      initialSheetPosition="half"
      panel={
        <article className="space-y-5 p-4 text-stone-800">
          {aboveBook}
          <RouteBookContents book={book} highlighting={listHighlighting} />
        </article>
      }
      map={<HikingMap focusBounds={bookBounds} routeLines={routeLines} {...mapHighlighting} />}
    />
  );
}
