import { Link } from "react-router";

import type { RouteDetail } from "~/lib/route-data";
import { isMultiDay } from "~/lib/walking-time";

const FOCUS_RING = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-600";
const PRIMARY_CLASS_NAME = `flex min-h-11 flex-1 items-center justify-center rounded-lg bg-accent-700 px-4 font-semibold text-white hover:bg-accent-800 ${FOCUS_RING}`;
const SECONDARY_CLASS_NAME = `flex min-h-11 items-center justify-center rounded-lg border border-stone-400 px-4 font-semibold text-stone-800 hover:bg-stone-100 ${FOCUS_RING}`;

/**
 * The one thing to do next, and the download beside it: "Plan a trip" for a multi-day route, with a small GPX
 * button; for a day walk, the GPX download alone.
 */
export function RouteActions({ route }: { route: RouteDetail }) {
  const gpxPath = `/api/routes/${route.slug}/gpx`;
  const gpxFileName = `${route.slug}.gpx`;
  if (route.walkingSeconds === null || !isMultiDay(route.walkingSeconds)) {
    return (
      <div className="flex">
        <a href={gpxPath} download={gpxFileName} className={PRIMARY_CLASS_NAME}>
          Download GPX
        </a>
      </div>
    );
  }
  return (
    <div className="flex gap-2">
      <Link to={`/routes/${route.slug}/plan`} className={PRIMARY_CLASS_NAME}>
        Plan a trip
      </Link>
      <a href={gpxPath} download={gpxFileName} aria-label="Download GPX" className={SECONDARY_CLASS_NAME}>
        GPX
      </a>
    </div>
  );
}
