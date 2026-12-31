import { type ReactNode, useState } from "react";
import { Link } from "react-router";

import type { RouteDetail } from "~/lib/route-data";

import { AppHeader } from "../AppHeader";
import { MAP_PAGE_BODY_CLASS_NAME, MAP_PAGE_CLASS_NAME, MAP_PANE_CLASS_NAME } from "../map-page-layout";
import { RoutePanel } from "../RoutePanel";

/** Where someone is pointing on the profile or map, and the last point they pointed at (to start or finish there). */
export function usePointing(slug: string) {
  const [pointed, setPointed] = useState<{ slug: string; distanceM: number } | null>(null);
  const [lastPointed, setLastPointed] = useState<{ slug: string; distanceM: number } | null>(null);
  const pointAt = (distanceM: number | null) => {
    setPointed(distanceM === null ? null : { slug, distanceM });
    if (distanceM !== null) setLastPointed({ slug, distanceM });
  };
  return {
    pointedDistanceM: pointed?.slug === slug ? pointed.distanceM : null,
    lastPointedKm: lastPointed?.slug === slug ? lastPointed.distanceM / 1000 : null,
    pointAt,
  };
}

/** The trip's elevation profile, with its days as bands, wherever the page puts it. Not printed. */
export function PlanProfile({ children }: { children: ReactNode }) {
  return (
    <section aria-label="Elevation profile" className="space-y-2 print:hidden">
      {children}
    </section>
  );
}

/**
 * A trip's page, the planner or a saved plan: a panel (a bottom sheet on phones) with a link back to the route, a
 * heading and the trip, beside the map, and the next step kept in view at the panel's foot. Printing keeps just the
 * panel's trip.
 */
export function PlanPage({
  route,
  heading,
  children,
  footer,
  map,
}: {
  route: RouteDetail;
  heading: ReactNode;
  children: ReactNode;
  /** The next step, kept in view below the trip (RoutePanel's footer). */
  footer?: ReactNode;
  map: ReactNode;
}) {
  return (
    <div className={MAP_PAGE_CLASS_NAME}>
      <AppHeader />
      <div className={MAP_PAGE_BODY_CLASS_NAME}>
        <RoutePanel initialSheetPosition="half" footer={footer}>
          <article className="space-y-5 p-4">
            <header className="space-y-1">
              <p className="text-sm print:hidden">
                <Link
                  to={`/routes/${route.slug}`}
                  className="font-medium text-accent-700 underline underline-offset-2 hover:text-accent-800"
                >
                  {`← ${route.name}`}
                </Link>
              </p>
              {heading}
            </header>
            {children}
          </article>
        </RoutePanel>
        <main className={MAP_PANE_CLASS_NAME}>{map}</main>
      </div>
    </div>
  );
}
