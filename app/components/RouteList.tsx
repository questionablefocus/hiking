import { useEffect, useRef } from "react";
import { Link } from "react-router";

import { type DistanceUnits, useDistanceUnits } from "~/lib/distance-units";
import { formatDistance, formatHeight, formatWalkingEffort, formatWalkingTime } from "~/lib/format";
import type { ListedRoute, RouteSummary } from "~/lib/route-data";
import type { RouteHighlighting } from "~/lib/use-route-highlight";

/** Stages are each walked in a day, so they show hours; whole routes show days when they take more than one. */
export type WalkingEstimate = "days-or-hours" | "hours";

function walkingFact(walkingSeconds: number, estimate: WalkingEstimate, thruHikeTimeFactor?: number): string {
  return estimate === "hours"
    ? `about ${formatWalkingTime(walkingSeconds)}`
    : formatWalkingEffort(walkingSeconds, thruHikeTimeFactor);
}

function routeFacts(route: RouteSummary, units: DistanceUnits, estimate: WalkingEstimate): string[] {
  return [
    formatDistance(route.distanceM, units),
    route.ascentM === null ? null : `${formatHeight(route.ascentM, units)} ascent`,
    route.walkingSeconds === null ? null : walkingFact(route.walkingSeconds, estimate, route.thruHikeTimeFactor),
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

/** Handles a pointer event only from a mouse: a tap on a touchscreen follows the link instead. */
function fromMouse(handle: () => void) {
  return (event: React.PointerEvent) => {
    if (event.pointerType === "mouse") handle();
  };
}

/**
 * A route's list item that picks out its route while a mouse is over it or its link has focus, and is marked while
 * its route is picked out. Picked out on the map, it's brought into view in the list (scrolling the panel, never the
 * page).
 */
export function HighlightableRouteItem({
  slug,
  highlighting: { highlight, onHighlight },
  children,
}: {
  slug: string;
  highlighting: RouteHighlighting;
  children: React.ReactNode;
}) {
  const itemRef = useRef<HTMLLIElement>(null);
  const pickedOn = highlight?.slug === slug ? highlight.pickedOn : null;
  const isPickedOnMap = pickedOn === "map";
  useEffect(() => {
    if (isPickedOnMap) itemRef.current?.scrollIntoView({ block: "nearest" });
  }, [isPickedOnMap]);

  return (
    // The item only follows its link's focus, and the mouse, to pick out its route: the link is what's interactive.
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
    <li
      ref={itemRef}
      data-highlighted={pickedOn !== null}
      onPointerEnter={fromMouse(() => onHighlight(slug))}
      onPointerLeave={fromMouse(() => onHighlight(null))}
      onFocus={() => onHighlight(slug)}
      onBlur={() => onHighlight(null)}
      className={
        pickedOn === null
          ? undefined
          : "relative bg-orange-50 before:absolute before:inset-y-0 before:left-0 before:w-1 before:bg-orange-700"
      }
    >
      {children}
    </li>
  );
}

/**
 * Routes as a list of links to their pages, with distance, ascent and estimated walking time. Beside a map, given
 * `highlighting`, each item picks out its route's line.
 */
export function RouteList({
  routes,
  label = "Routes",
  walkingEstimate = "days-or-hours",
  highlighting,
}: {
  routes: ListedRoute[];
  label?: string;
  walkingEstimate?: WalkingEstimate;
  highlighting?: RouteHighlighting;
}) {
  return (
    <ul aria-label={label} className="divide-y divide-stone-200">
      {routes.map((route) => {
        const link = <RouteListLink route={route} walkingEstimate={walkingEstimate} />;
        return highlighting ? (
          <HighlightableRouteItem key={route.slug} slug={route.slug} highlighting={highlighting}>
            {link}
          </HighlightableRouteItem>
        ) : (
          <li key={route.slug}>{link}</li>
        );
      })}
    </ul>
  );
}
