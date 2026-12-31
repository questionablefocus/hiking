import { useCallback, useMemo, useState, useSyncExternalStore } from "react";

/**
 * Where someone is pointing on the elevation profile or map, scoped to one route or plan so client-side navigation
 * never leaks a highlight across pages.
 */
export function usePointing(scopeKey: string) {
  const [pointed, setPointed] = useState<{ scopeKey: string; distanceM: number } | null>(null);
  const [lastPointed, setLastPointed] = useState<{ scopeKey: string; distanceM: number } | null>(null);
  const pointAt = useCallback(
    (distanceM: number | null) => {
      setPointed(distanceM === null ? null : { scopeKey, distanceM });
      if (distanceM !== null) setLastPointed({ scopeKey, distanceM });
    },
    [scopeKey],
  );
  return {
    pointedDistanceM: pointed?.scopeKey === scopeKey ? pointed.distanceM : null,
    lastPointedKm: lastPointed?.scopeKey === scopeKey ? lastPointed.distanceM / 1000 : null,
    pointAt,
  };
}

/**
 * A tiny external store for hover pointing on the planner, so moving the pointer over the elevation profile or map
 * only re-renders the chart, map marker and start/finish buttons—never the itinerary or settings forms.
 */
export interface PointingStore {
  scopeKey: string;
  subscribe: (listener: () => void) => () => void;
  getPointedDistanceM: () => number | null;
  getLastPointedKm: () => number | null;
  pointAt: (distanceM: number | null) => void;
}

function createPointingStore(scopeKey: string): PointingStore {
  let pointedDistanceM: number | null = null;
  let lastPointedKm: number | null = null;
  const listeners = new Set<() => void>();
  return {
    scopeKey,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getPointedDistanceM: () => pointedDistanceM,
    getLastPointedKm: () => lastPointedKm,
    pointAt: (distanceM) => {
      const nextLastKm = distanceM === null ? lastPointedKm : distanceM / 1000;
      if (pointedDistanceM === distanceM && lastPointedKm === nextLastKm) return;
      pointedDistanceM = distanceM;
      lastPointedKm = nextLastKm;
      for (const listener of listeners) listener();
    },
  };
}

export function usePointingStore(scopeKey: string): PointingStore {
  return useMemo(() => createPointingStore(scopeKey), [scopeKey]);
}

export function usePointedDistanceM(store: PointingStore): number | null {
  return useSyncExternalStore(store.subscribe, store.getPointedDistanceM, () => null);
}

export function useLastPointedKm(store: PointingStore): number | null {
  return useSyncExternalStore(store.subscribe, store.getLastPointedKm, () => null);
}
