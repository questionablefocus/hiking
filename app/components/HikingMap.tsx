import type { Map as MapLibreMap, ScaleControl } from "maplibre-gl";

import "maplibre-gl/dist/maplibre-gl.css";
import { useEffect, useEffectEvent, useRef, useState } from "react";

import { DISTANCE_UNITS, useDistanceUnits } from "~/lib/distance-units";
import type { BoundingBox, RouteLines } from "~/lib/route-data";

interface HikingMapProps {
  /** Route lines to draw. */
  routeLines?: RouteLines | null;
  /** Called with the visible area once the map has loaded and after each pan or zoom. */
  onViewChange?: (bbox: BoundingBox) => void;
  /** Called with the slug of a route line that's clicked or tapped. */
  onRouteSelect?: (slug: string) => void;
}

interface LoadedMap {
  map: MapLibreMap;
  scaleControl: ScaleControl;
  showRouteLines: (map: MapLibreMap, lines: RouteLines) => void;
}

function visibleBoundingBox(map: MapLibreMap): BoundingBox {
  const bounds = map.getBounds();
  return [bounds.getWest(), bounds.getSouth(), bounds.getEast(), bounds.getNorth()];
}

/** Full-size MapLibre map. MapLibre needs the browser, so it loads after hydration. */
export function HikingMap({ routeLines, onViewChange, onRouteSelect }: HikingMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [units] = useDistanceUnits();
  const [loadedMap, setLoadedMap] = useState<LoadedMap | null>(null);
  // The map's event handlers are bound once, when it's created, and always call the latest callbacks.
  const reportView = useEffectEvent((map: MapLibreMap) => onViewChange?.(visibleBoundingBox(map)));
  const reportRouteSelected = useEffectEvent((slug: string) => onRouteSelect?.(slug));

  useEffect(() => {
    let removeMap: (() => void) | undefined;
    let isUnmounted = false;

    Promise.all([import("~/lib/hiking-map.client"), import("~/lib/route-lines-layer.client")]).then(
      ([{ createHikingMap }, routeLinesLayer]) => {
        if (isUnmounted || !containerRef.current) return;
        const { map, scaleControl } = createHikingMap(containerRef.current);
        removeMap = () => map.remove();
        routeLinesLayer.onRouteLineSelected(map, reportRouteSelected);
        map.on("moveend", () => reportView(map));
        map.once("load", () => {
          setLoadedMap({ map, scaleControl, showRouteLines: routeLinesLayer.showRouteLines });
          reportView(map);
        });
      },
    );

    return () => {
      isUnmounted = true;
      removeMap?.();
    };
  }, []);

  useEffect(() => {
    loadedMap?.scaleControl.setUnit(DISTANCE_UNITS[units].scaleUnit);
  }, [loadedMap, units]);

  useEffect(() => {
    if (loadedMap && routeLines) loadedMap.showRouteLines(loadedMap.map, routeLines);
  }, [loadedMap, routeLines]);

  // MapLibre's stylesheet makes the map container position: relative, so an outer element does the positioning.
  return (
    <div className="absolute inset-0">
      <div
        ref={containerRef}
        data-testid="map"
        data-loaded={loadedMap !== null}
        data-route-lines={loadedMap && routeLines ? routeLines.features.length : 0}
        className="h-full w-full bg-stone-100"
      />
    </div>
  );
}
