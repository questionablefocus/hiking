import { useMemo, useState } from "react";

import type { PlaceAlongRoute } from "./place-data";
import type { RouteDetail } from "./route-data";
import {
  type DayEndChoice,
  type DayTarget,
  defaultTripInputs,
  type Direction,
  type OvernightRules,
  planTrip,
  type TripInputs,
  type TripPace,
  type TripPlan,
} from "./trip-planner";
import { useApiJson } from "./use-api-json";
import { type RouteProfile, useRouteProfile } from "./use-route-profile";
import { estimateWalkingSeconds } from "./walking-time";

export interface TripPlanner {
  /** Null until the route's profile has loaded. */
  inputs: TripInputs | null;
  plan: TripPlan | null;
  routeProfile: RouteProfile | null;
  /** Every place along the route within the overnight distance, as the plan sees them. */
  places: PlaceAlongRoute[] | null;
  isLoading: boolean;
  setPace: (pace: TripPace) => void;
  setDirection: (direction: Direction) => void;
  setStretch: (fromKm: number, toKm: number) => void;
  setRules: (rules: OvernightRules) => void;
  setDayTarget: (walkingDayNumber: number, target: DayTarget | null) => void;
  setDayEnd: (walkingDayNumber: number, choice: DayEndChoice | null) => void;
  toggleRestAfterNight: (night: number) => void;
}

function withoutKey<T>(record: Record<number, T>, key: number): Record<number, T> {
  return Object.fromEntries(Object.entries(record).filter(([recordKey]) => Number(recordKey) !== key));
}

/** Day targets and day ends are tied to the days of one plan, so a new pace, direction or stretch drops them. */
function startDaysAfresh(current: TripInputs): TripInputs {
  return { ...current, dayTargets: {}, dayEnds: {} };
}

/**
 * The planner's state for one route: its inputs (starting from the whole route in its recommended days), the places
 * it can use, and the plan worked out from them. Changing the pace, direction or stretch starts the days afresh;
 * a day's own target or end only moves the days after it.
 */
export function useTripPlanner(route: RouteDetail, savedInputs: TripInputs | null = null): TripPlanner {
  const routeProfile = useRouteProfile(route.slug);
  const [changedInputs, setChangedInputs] = useState<TripInputs | null>(savedInputs);
  const inputs = useMemo(() => {
    if (changedInputs) return changedInputs;
    if (!routeProfile) return null;
    const walkingSeconds = route.walkingSeconds ?? estimateWalkingSeconds(routeProfile.profile);
    return defaultTripInputs(routeProfile.profile, route.distanceM / 1000, walkingSeconds);
  }, [changedInputs, routeProfile, route]);

  const placesPath = `/api/routes/${encodeURIComponent(route.slug)}/places`;
  const radiusM = inputs?.rules.maxOffRouteM ?? 2000;
  const fetchedPlaces = useApiJson<{ places: PlaceAlongRoute[] }>(`${placesPath}?radius=${radiusM}`);
  const places = fetchedPlaces.dataPath?.startsWith(`${placesPath}?`) ? (fetchedPlaces.data?.places ?? null) : null;

  const plan = useMemo(
    () => (routeProfile && places && inputs ? planTrip(routeProfile.profile, places, inputs) : null),
    [routeProfile, places, inputs],
  );

  const change = (changeInputs: (current: TripInputs) => TripInputs) => {
    if (inputs) setChangedInputs(changeInputs(inputs));
  };

  return {
    inputs,
    plan,
    routeProfile,
    places,
    isLoading: fetchedPlaces.isLoading || !routeProfile,
    setPace: (pace) => change((current) => ({ ...startDaysAfresh(current), pace })),
    setDirection: (direction) => change((current) => ({ ...startDaysAfresh(current), direction })),
    setStretch: (fromKm, toKm) =>
      change((current) => ({
        ...startDaysAfresh(current),
        fromKm: Math.min(fromKm, toKm),
        toKm: Math.max(fromKm, toKm),
      })),
    setRules: (rules) => change((current) => ({ ...current, rules, dayEnds: {} })),
    setDayTarget: (day, target) =>
      change((current) => ({
        ...current,
        dayTargets: target ? { ...current.dayTargets, [day]: target } : withoutKey(current.dayTargets, day),
        dayEnds: withoutKey(current.dayEnds, day),
      })),
    setDayEnd: (day, choice) =>
      change((current) => ({
        ...current,
        dayEnds: choice ? { ...current.dayEnds, [day]: choice } : withoutKey(current.dayEnds, day),
      })),
    toggleRestAfterNight: (night) =>
      change((current) => ({
        ...current,
        restAfterNights: current.restAfterNights.includes(night)
          ? current.restAfterNights.filter((restNight) => restNight !== night)
          : [...current.restAfterNights, night].toSorted((a, b) => a - b),
      })),
  };
}
