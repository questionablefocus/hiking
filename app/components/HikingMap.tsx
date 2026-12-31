import type { Map as MapLibreMap, ScaleControl } from "maplibre-gl";

import "maplibre-gl/dist/maplibre-gl.css";
import { useEffect, useEffectEvent, useRef, useState } from "react";

import { DISTANCE_UNITS, useDistanceUnits } from "~/lib/distance-units";
import type { PlaceAlongRoute } from "~/lib/place-data";
import type { BoundingBox, Position, RouteGeometry, RouteLines } from "~/lib/route-data";
import type { RouteLinePointer } from "~/lib/route-lines-layer.client";
import type { TripOverlay } from "~/lib/trip-overlay";
import { useBasemap } from "~/lib/use-basemap";

interface HikingMapProps {
  /** An area to show, such as a route's bounding box, kept clear of the map's edges and the bottom sheet. */
  focusBounds?: BoundingBox;
  /** Route lines to draw. */
  routeLines?: RouteLines | null;
  /** Called with the visible area once the map has loaded and after each pan or zoom. */
  onViewChange?: (bbox: BoundingBox) => void;
  /** Called with the slug of a route line that's clicked or tapped, and whether by mouse or touch. */
  onRouteSelect?: (slug: string, pointer: RouteLinePointer) => void;
  /** The route whose line to pick out from the others, such as the one whose list item is pointed at. */
  highlightedRouteSlug?: string | null;
  /** Called with the slug of the route line a mouse is over, and null when it leaves the lines. */
  onRouteHover?: (slug: string | null) => void;
  /** A point on the route to mark, such as the one picked on the elevation profile. */
  highlightedPosition?: Position | null;
  /** Called with the position under the pointer on a route line (or tapped), and null when it leaves the line. */
  onRoutePointed?: (position: Position | null) => void;
  /** Places to mark, such as places to stay along the route. */
  places?: PlaceAlongRoute[] | null;
  /** The place whose marker to enlarge (and bring into view). */
  selectedPlaceId?: string | null;
  /** Called with the ID of a place whose marker is clicked or tapped. */
  onPlaceSelect?: (placeId: string) => void;
  /** A planned trip: its days' stretches and the nights between them. */
  tripOverlay?: TripOverlay | null;
}

interface LoadedMap {
  map: MapLibreMap;
  scaleControl: ScaleControl;
  showRouteLines: (map: MapLibreMap, lines: RouteLines | null) => void;
  showHighlightedRouteLine: (map: MapLibreMap, slug: string | null) => void;
  showHighlightedPoint: (map: MapLibreMap, position: Position | null) => void;
  showPlaces: (map: MapLibreMap, places: PlaceAlongRoute[] | null) => void;
  showSelectedPlace: (map: MapLibreMap, place: PlaceAlongRoute | null) => void;
  showTripOverlay: (map: MapLibreMap, overlay: TripOverlay | null) => void;
  fitTo: (bounds: BoundingBox) => void;
}

function visibleBoundingBox(map: MapLibreMap): BoundingBox {
  const bounds = map.getBounds();
  return [bounds.getWest(), bounds.getSouth(), bounds.getEast(), bounds.getNorth()];
}

/**
 * Keeps a point's screen position, updated after every pan, on the map element under `datasetKey`, for end-to-end
 * tests, which can't reach inside the map's canvas. Returns a function that stops updating it.
 */
function keepScreenPositionOnElement(
  map: MapLibreMap,
  element: HTMLElement,
  datasetKey: string,
  position: Position | null,
): () => void {
  const record = () => {
    const pixel = position ? map.project(position) : null;
    element.dataset[datasetKey] = pixel ? `${Math.round(pixel.x)},${Math.round(pixel.y)}` : "";
  };
  record();
  map.on("moveend", record);
  return () => {
    map.off("moveend", record);
  };
}

/** A point on a route's line: the middle point of its longest part. */
function pointOnLine({ geometry }: RouteGeometry): Position | null {
  const longestPart = geometry.coordinates.reduce<Position[]>(
    (longest, part) => (part.length > longest.length ? part : longest),
    [],
  );
  return longestPart[Math.floor(longestPart.length / 2)] ?? null;
}

/** Full-size MapLibre map. MapLibre needs the browser, so it loads after hydration. */
export function HikingMap({
  focusBounds,
  routeLines,
  onViewChange,
  onRouteSelect,
  highlightedRouteSlug,
  onRouteHover,
  highlightedPosition,
  onRoutePointed,
  places,
  selectedPlaceId,
  onPlaceSelect,
  tripOverlay,
}: HikingMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [units] = useDistanceUnits();
  const [loadedMap, setLoadedMap] = useState<LoadedMap | null>(null);
  const [mapFailed, setMapFailed] = useState(false);
  // The map's event handlers are bound once, when it's created, and always call the latest callbacks.
  const reportView = useEffectEvent((map: MapLibreMap) => onViewChange?.(visibleBoundingBox(map)));
  const reportRouteSelected = useEffectEvent((slug: string, pointer: RouteLinePointer) =>
    onRouteSelect?.(slug, pointer),
  );
  const reportRouteHovered = useEffectEvent((slug: string | null) => onRouteHover?.(slug));
  const reportRoutePointed = useEffectEvent((position: Position | null) => onRoutePointed?.(position));
  const reportPlaceSelected = useEffectEvent((placeId: string) => onPlaceSelect?.(placeId));
  const hasRouteSelect = useEffectEvent(() => Boolean(onRouteSelect));
  const hasPlaceSelect = useEffectEvent(() => Boolean(onPlaceSelect));
  const initialBounds = useEffectEvent(() => focusBounds);
  const appliedFocusKeyRef = useRef<string | undefined>(focusBounds?.join(","));
  const basemap = useBasemap();
  const initialBasemap = useEffectEvent(() => basemap);

  useEffect(() => {
    let removeMap: (() => void) | undefined;
    let isUnmounted = false;

    Promise.all([
      import("~/lib/hiking-map.client"),
      import("~/lib/map-overlays.client"),
      import("~/lib/route-lines-layer.client"),
      import("~/lib/places-layer.client"),
      import("~/lib/trip-layer.client"),
    ])
      .then(async ([{ createHikingMap, routeFitOptions }, overlays, routeLinesLayer, placesLayer, tripLayer]) => {
        const container = containerRef.current;
        if (isUnmounted || !container) return;
        const bounds = initialBounds();
        appliedFocusKeyRef.current = bounds?.join(",");
        const { map, scaleControl } = await createHikingMap(container, initialBasemap(), bounds);
        if (isUnmounted) {
          map.remove();
          return;
        }
        removeMap = () => map.remove();
        routeLinesLayer.onRouteLineSelected(map, {
          onSelect: reportRouteSelected,
          onHover: reportRouteHovered,
          isInteractive: hasRouteSelect,
          isOverOtherInteractive: (point) =>
            hasPlaceSelect() && overlays.hasRenderedFeaturesAt(map, point, overlays.PLACE_LAYER_IDS),
        });
        routeLinesLayer.onRouteLinePointed(map, reportRoutePointed);
        placesLayer.onPlaceMarkerSelected(map, {
          onSelect: reportPlaceSelected,
          isInteractive: hasPlaceSelect,
          isOverOtherInteractive: (point) =>
            hasRouteSelect() && overlays.hasRenderedFeaturesAt(map, point, [overlays.ROUTE_TAP_TARGET_LAYER_ID]),
        });
        map.on("moveend", () => reportView(map));
        map.once("load", () => {
          setLoadedMap({
            map,
            scaleControl,
            showRouteLines: routeLinesLayer.showRouteLines,
            showHighlightedRouteLine: routeLinesLayer.showHighlightedRouteLine,
            showHighlightedPoint: routeLinesLayer.showHighlightedPoint,
            showPlaces: placesLayer.showPlaces,
            showSelectedPlace: placesLayer.showSelectedPlace,
            showTripOverlay: tripLayer.showTripOverlay,
            fitTo: (nextBounds) => map.fitBounds(nextBounds, routeFitOptions(container)),
          });
          reportView(map);
        });
      })
      .catch((error: unknown) => {
        console.warn(error);
        if (!isUnmounted) setMapFailed(true);
      });

    return () => {
      isUnmounted = true;
      removeMap?.();
    };
  }, []);

  useEffect(() => {
    loadedMap?.scaleControl.setUnit(DISTANCE_UNITS[units].scaleUnit);
  }, [loadedMap, units]);

  useEffect(() => {
    if (loadedMap) loadedMap.showRouteLines(loadedMap.map, routeLines ?? null);
  }, [loadedMap, routeLines]);

  const highlightedRouteLine = highlightedRouteSlug
    ? routeLines?.features.find((line) => line.properties.slug === highlightedRouteSlug)
    : undefined;
  useEffect(() => {
    const container = containerRef.current;
    if (!loadedMap || !container) return;
    loadedMap.showHighlightedRouteLine(loadedMap.map, highlightedRouteLine?.properties.slug ?? null);
    const pointOnHighlightedLine = highlightedRouteLine ? pointOnLine(highlightedRouteLine) : null;
    return keepScreenPositionOnElement(loadedMap.map, container, "highlightedRoutePixel", pointOnHighlightedLine);
  }, [loadedMap, highlightedRouteLine]);

  useEffect(() => {
    if (loadedMap) loadedMap.showPlaces(loadedMap.map, places ?? null);
  }, [loadedMap, places]);

  useEffect(() => {
    if (loadedMap) loadedMap.showTripOverlay(loadedMap.map, tripOverlay ?? null);
  }, [loadedMap, tripOverlay]);

  const selectedPlace = places?.find((place) => place.id === selectedPlaceId) ?? null;
  useEffect(() => {
    const container = containerRef.current;
    if (!loadedMap || !container) return;
    loadedMap.showSelectedPlace(loadedMap.map, selectedPlace);
    const selectedPlacePosition: Position | null = selectedPlace ? [selectedPlace.lon, selectedPlace.lat] : null;
    return keepScreenPositionOnElement(loadedMap.map, container, "selectedPlacePixel", selectedPlacePosition);
  }, [loadedMap, selectedPlace]);

  // Keyed by value, so re-rendering with the same point doesn't redraw it. The marker's screen position is kept
  // on the element for end-to-end tests, which can't reach inside the map's canvas.
  const highlightKey = highlightedPosition?.join(",") ?? null;
  useEffect(() => {
    const container = containerRef.current;
    if (!loadedMap || !container) return;
    const position = highlightKey ? (highlightKey.split(",").map(Number) as Position) : null;
    loadedMap.showHighlightedPoint(loadedMap.map, position);
    return keepScreenPositionOnElement(loadedMap.map, container, "highlightPixel", position);
  }, [loadedMap, highlightKey]);

  // Follows a change of focus, such as moving from a route to one of its stages. Keyed by the corners'
  // values, so a new array with the same corners doesn't move the map, and skips the initial bounds already fitted.
  const focusKey = focusBounds?.join(",");
  useEffect(() => {
    if (!loadedMap || !focusKey || focusKey === appliedFocusKeyRef.current) return;
    appliedFocusKeyRef.current = focusKey;
    loadedMap.fitTo(focusKey.split(",").map(Number) as BoundingBox);
  }, [loadedMap, focusKey]);

  // MapLibre's stylesheet makes the map container position: relative, so an outer element does the positioning.
  return (
    <div className="absolute inset-0">
      <div
        ref={containerRef}
        data-testid="map"
        data-loaded={loadedMap !== null}
        data-route-lines={loadedMap && routeLines ? routeLines.features.length : 0}
        data-highlighted-route={loadedMap ? (highlightedRouteLine?.properties.slug ?? "") : ""}
        data-places={loadedMap && places ? places.length : 0}
        data-trip-days={loadedMap && tripOverlay ? tripOverlay.days.length : 0}
        data-trip-nights={loadedMap && tripOverlay ? tripOverlay.overnights.length : 0}
        data-selected-place={loadedMap ? (selectedPlace?.id ?? "") : ""}
        className="h-full w-full bg-stone-100"
      />
      {mapFailed && (
        <output className="absolute inset-0 flex items-center justify-center bg-stone-100 p-6 text-center text-sm text-stone-700">
          Couldn&apos;t load the map in this browser. You can still browse routes and plan trips using the panel.
        </output>
      )}
    </div>
  );
}
