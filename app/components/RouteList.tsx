import { Link } from "react-router";

import { type DistanceUnits, useDistanceUnits } from "~/lib/distance-units";
import { formatDistance, formatHeight, formatWalkingTime } from "~/lib/format";
import type { RouteSummary } from "~/lib/route-data";

function routeFacts(route: RouteSummary, units: DistanceUnits): string[] {
  return [
    formatDistance(route.distanceM, units),
    route.ascentM === null ? null : `${formatHeight(route.ascentM, units)} ascent`,
    route.walkingSeconds === null ? null : `about ${formatWalkingTime(route.walkingSeconds)}`,
    route.roundtrip ? "loop" : null,
  ].filter((fact) => fact !== null);
}

/** Routes as a list of links to their pages, with distance, ascent and estimated walking time. */
export function RouteList({ routes, label = "Routes" }: { routes: RouteSummary[]; label?: string }) {
  const [units] = useDistanceUnits();

  return (
    <ul aria-label={label} className="divide-y divide-stone-200">
      {routes.map((route) => (
        <li key={route.slug}>
          <Link
            to={`/routes/${route.slug}`}
            className="block px-4 py-3 hover:bg-stone-50 focus-visible:bg-stone-50 focus-visible:outline-none"
          >
            <span className="block font-semibold text-stone-900">{route.name}</span>
            <span className="block text-sm text-stone-700">{routeFacts(route, units).join(" · ")}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
