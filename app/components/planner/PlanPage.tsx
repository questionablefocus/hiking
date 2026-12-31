import type { ReactNode } from "react";
import { Link } from "react-router";

import type { RouteDetail } from "~/lib/route-data";

import { MapPageShell } from "../MapPageShell";

export { usePointing } from "~/lib/use-pointing";

/**
 * A trip's page, the planner or a saved plan: a panel (a bottom sheet on phones) with a link back to the route, a
 * heading, the elevation profile and the trip, beside the map. Printing keeps just the panel's trip.
 */
export function PlanPage({
  route,
  heading,
  profileChart,
  children,
  map,
}: {
  route: RouteDetail;
  heading: ReactNode;
  /** Null to leave the profile out, such as while it loads on a saved plan. */
  profileChart: ReactNode | null;
  children: ReactNode;
  map: ReactNode;
}) {
  return (
    <MapPageShell
      initialSheetPosition="half"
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
          {profileChart && (
            <section aria-label="Elevation profile" className="space-y-2 print:hidden">
              {profileChart}
            </section>
          )}
          {children}
        </article>
      }
      map={map}
    />
  );
}
