import type { ReactNode } from "react";
import { Link } from "react-router";

import type { RouteDetail } from "~/lib/route-data";

import { MapPageShell } from "../MapPageShell";

export { usePointing } from "~/lib/use-pointing";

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
    <MapPageShell
      initialSheetPosition="half"
      footer={footer}
      panel={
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
      }
      map={map}
    />
  );
}
