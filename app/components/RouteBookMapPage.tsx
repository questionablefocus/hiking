import { useMemo, useState } from "react";
import { useNavigate } from "react-router";

import type { RouteBook } from "~/lib/route-books";
import { boundingBoxAround } from "~/lib/route-data";
import type { RouteLinePointer } from "~/lib/route-lines-layer.client";
import { useOverviewLinesOf } from "~/lib/use-overview-lines";

import { DataSourcesFooter } from "./DataSourcesFooter";
import { HikingMap } from "./HikingMap";
import { MAP_PAGE_BODY_CLASS_NAME, MAP_PAGE_CLASS_NAME, MAP_PANE_CLASS_NAME } from "./map-page-layout";
import { RouteBookContents, type RouteHighlight } from "./RouteBookContents";
import { RoutePanel } from "./RoutePanel";

/**
 * A route book as a map page: the book in the route panel, and its routes on the map, drawn from the browsing
 * overview's lines file (no database reads, and no request per route). Pointing at a route in the list or on the map
 * picks it out in both. A mouse click on a line opens its route; on a touchscreen, the first tap picks it out and a
 * second opens it. Without the lines file the map is empty and the list works as ever.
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
  const [highlight, setHighlight] = useState<RouteHighlight | null>(null);
  const navigate = useNavigate();

  // A mouse moving along a line reports it over and over: the same highlight keeps the same value, so nothing re-renders.
  const highlightFrom = (pickedOn: RouteHighlight["pickedOn"]) => (slug: string | null) =>
    setHighlight((current) => {
      if (slug === null) return null;
      return current?.slug === slug && current.pickedOn === pickedOn ? current : { slug, pickedOn };
    });
  const openOrHighlightRoute = (slug: string, pointer: RouteLinePointer) => {
    if (pointer === "touch" && highlight?.slug !== slug) setHighlight({ slug, pickedOn: "map" });
    else navigate(`/routes/${slug}`);
  };

  return (
    <div className={MAP_PAGE_CLASS_NAME}>
      {header}
      <div className={MAP_PAGE_BODY_CLASS_NAME}>
        <RoutePanel initialSheetPosition="half">
          <article className="space-y-5 p-4 text-stone-800">
            {aboveBook}
            <RouteBookContents book={book} highlight={highlight} onHighlight={highlightFrom("list")} />
          </article>
          <DataSourcesFooter />
        </RoutePanel>
        <main className={MAP_PANE_CLASS_NAME}>
          <HikingMap
            focusBounds={bookBounds}
            routeLines={routeLines}
            highlightedRouteSlug={highlight?.slug ?? null}
            onRouteHover={highlightFrom("map")}
            onRouteSelect={openOrHighlightRoute}
          />
        </main>
      </div>
    </div>
  );
}
