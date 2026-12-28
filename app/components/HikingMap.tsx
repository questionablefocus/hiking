import type { ScaleControl } from "maplibre-gl";

import "maplibre-gl/dist/maplibre-gl.css";
import { useEffect, useRef, useState } from "react";

import { DISTANCE_UNITS, useDistanceUnits } from "~/lib/distance-units";

/** Full-size MapLibre map. MapLibre needs the browser, so it loads after hydration. */
export function HikingMap() {
  const containerRef = useRef<HTMLDivElement>(null);
  const [units] = useDistanceUnits();
  const [scaleControl, setScaleControl] = useState<ScaleControl | null>(null);
  const [hasLoaded, setHasLoaded] = useState(false);

  useEffect(() => {
    let removeMap: (() => void) | undefined;
    let isUnmounted = false;

    import("~/lib/hiking-map.client").then(({ createHikingMap }) => {
      if (isUnmounted || !containerRef.current) return;
      const hikingMap = createHikingMap(containerRef.current);
      hikingMap.map.once("load", () => setHasLoaded(true));
      setScaleControl(hikingMap.scaleControl);
      removeMap = () => hikingMap.map.remove();
    });

    return () => {
      isUnmounted = true;
      removeMap?.();
    };
  }, []);

  useEffect(() => {
    scaleControl?.setUnit(DISTANCE_UNITS[units].scaleUnit);
  }, [scaleControl, units]);

  // MapLibre's stylesheet makes the map container position: relative, so an outer element does the positioning.
  return (
    <div className="absolute inset-0">
      <div ref={containerRef} data-testid="map" data-loaded={hasLoaded} className="h-full w-full bg-stone-100" />
    </div>
  );
}
