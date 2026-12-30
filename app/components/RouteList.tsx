import { Link } from "react-router";

import { type DistanceUnits, useDistanceUnits } from "~/lib/distance-units";
import { formatDistance, formatHeight, formatWalkingEffort, formatWalkingTime } from "~/lib/format";
import type { ListedRoute, RouteSummary } from "~/lib/route-data";

/** Stages are each walked in a day, so they show hours; whole routes show days when they take more than one. */
export type WalkingEstimate = "days-or-hours" | "hours";

function walkingFact(walkingSeconds: number, estimate: WalkingEstimate): string {
  return estimate === "hours" ? `about ${formatWalkingTime(walkingSeconds)}` : formatWalkingEffort(walkingSeconds);
}

function routeFacts(route: RouteSummary, units: DistanceUnits, estimate: WalkingEstimate): string[] {
  return [
    formatDistance(route.distanceM, units),
    route.ascentM === null ? null : `${formatHeight(route.ascentM, units)} ascent`,
    route.walkingSeconds === null ? null : walkingFact(route.walkingSeconds, estimate),
    route.roundtrip ? "loop" : null,
  ].filter((fact) => fact !== null);
}

/**
 * A link to a route's page, with its distance, ascent and estimated walking time, and which of its parts a name
 * search found it by, if one did.
 */
export function RouteListLink({ route, walkingEstimate }: { route: ListedRoute; walkingEstimate: WalkingEstimate }) {
  const [units] = useDistanceUnits();

  return (
    <Link
      to={`/routes/${route.slug}`}
      className="block px-4 py-3 hover:bg-stone-50 focus-visible:bg-stone-50 focus-visible:outline-none"
    >
      <span className="block font-semibold text-stone-900">{route.name}</span>
      <span className="block text-sm text-stone-700">{routeFacts(route, units, walkingEstimate).join(" · ")}</span>
      {route.matchedPart && <span className="block text-sm text-accent-800">{`matches ${route.matchedPart}`}</span>}
    </Link>
  );
}

/** Routes as a list of links to their pages, with distance, ascent and estimated walking time. */
export function RouteList({
  routes,
  label = "Routes",
  walkingEstimate = "days-or-hours",
}: {
  routes: ListedRoute[];
  label?: string;
  walkingEstimate?: WalkingEstimate;
}) {
  return (
    <ul aria-label={label} className="divide-y divide-stone-200">
      {routes.map((route) => (
        <li key={route.slug}>
          <RouteListLink route={route} walkingEstimate={walkingEstimate} />
        </li>
      ))}
    </ul>
  );
}
