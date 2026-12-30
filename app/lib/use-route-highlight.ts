import { useState } from "react";
import { useNavigate } from "react-router";

import type { RouteLinePointer } from "./route-lines-layer.client";

/** The route picked out on the map and in the list, and where it was picked: on the map's line or its list item. */
export interface RouteHighlight {
  slug: string;
  pickedOn: "map" | "list";
}

/** A list of routes beside a map that picks out each route's line as its item is pointed at, and the other way round. */
export interface RouteHighlighting {
  highlight: RouteHighlight | null;
  /** Called with the slug of the route whose list item is pointed at or focused, and null when it no longer is. */
  onHighlight: (slug: string | null) => void;
}

/**
 * The route picked out on a map page with a list of routes beside the map: pointing at a route in the list or at its
 * line picks it out in both. A mouse click on a line opens its route; on a touchscreen, the first tap picks it out
 * and a second opens it. Gives the list's `highlighting` and the map's props.
 */
export function useRouteHighlight(): {
  listHighlighting: RouteHighlighting;
  mapHighlighting: {
    highlightedRouteSlug: string | null;
    onRouteHover: (slug: string | null) => void;
    onRouteSelect: (slug: string, pointer: RouteLinePointer) => void;
  };
} {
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

  return {
    listHighlighting: { highlight, onHighlight: highlightFrom("list") },
    mapHighlighting: {
      highlightedRouteSlug: highlight?.slug ?? null,
      onRouteHover: highlightFrom("map"),
      onRouteSelect: openOrHighlightRoute,
    },
  };
}
