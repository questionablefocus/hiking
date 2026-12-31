import { Link } from "react-router";

import type { RouteDetail } from "~/lib/route-data";
import { walkingEffortOf } from "~/lib/walking-time";

import { PRIMARY_BUTTON_CLASS_NAME } from "../button-styles";

/** Beside "Plan a trip": a small download, outlined so the plan stays the one thing to do. */
const GPX_BUTTON_CLASS_NAME =
  "flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-stone-300 px-4 font-semibold text-stone-800 hover:bg-stone-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-600";

/** Whether a route takes more than a day: then planning it is the next step. */
function isPlannable(route: RouteDetail): boolean {
  return route.walkingSeconds !== null && walkingEffortOf(route.walkingSeconds).kind !== "day";
}

/**
 * The one thing to do next, and the download beside it: "Plan a trip" for a route of more than a day, with a small
 * GPX button; for a day walk, the GPX download alone.
 */
export function RouteActions({ route }: { route: RouteDetail }) {
  const gpx = { href: `/api/routes/${route.slug}/gpx`, download: `${route.slug}.gpx` };
  return (
    <section aria-label="Next step" className="flex gap-2">
      {isPlannable(route) ? (
        <>
          <Link to={`/routes/${route.slug}/plan`} className={PRIMARY_BUTTON_CLASS_NAME}>
            Plan a trip
          </Link>
          <a {...gpx} aria-label="Download GPX" className={GPX_BUTTON_CLASS_NAME}>
            GPX
          </a>
        </>
      ) : (
        <a {...gpx} className={PRIMARY_BUTTON_CLASS_NAME}>
          Download GPX
        </a>
      )}
    </section>
  );
}
