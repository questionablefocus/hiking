import { useMemo, useState } from "react";

import { DEFAULT_PLACES_RADIUS_M, type PlaceAlongRoute, type PlaceCategory } from "./place-data";
import type { RouteDetail } from "./route-data";
import {
  type DayStats,
  dayStatsOf,
  evenDays,
  nightKmsOf,
  type StarredByNight,
  starredByNight,
  type StarredPlace,
  starredPlaceFrom,
  type TripDay,
  type TripInputs,
  walkingDaysAt,
  walkingDaysOf,
  withDayDistance,
  withDayEnd,
  withRestToggled,
  withWalkingDayCount,
} from "./trip-plan";
import type { Direction, TripStretch } from "./trip-track";
import { placesPath, useShownCategories } from "./use-places-along-route";
import { usePlacesLookups } from "./use-places-lookups";
import { type RouteProfile, useRouteProfile } from "./use-route-profile";
import { estimateWalkingSeconds, recommendedDays } from "./walking-time";

/** A plan to start from: a saved plan being edited as a copy. */
export interface StartingPlan {
  inputs: TripInputs;
  starred: StarredPlace[];
}

export interface TripPlanState {
  routeProfile: RouteProfile | null;
  /** Null until the route's profile has loaded (the default days come from its walking time). */
  inputs: TripInputs | null;
  days: DayStats[] | null;
  setWalkingDays: (walkingDays: number) => void;
  setDistancePerDay: (km: number) => void;
  setDayEnd: (walkingDayNumber: number, km: number) => void;
  setDayDistance: (walkingDayNumber: number, km: number) => void;
  toggleRestAfterNight: (night: number) => void;
  setDirection: (direction: Direction) => void;
  setStretch: (fromKm: number, toKm: number) => void;
  /** Kinds of place to show near each night's stop. None to start with (PLAN A3.1). */
  shownCategories: ReadonlySet<PlaceCategory>;
  toggleCategory: (category: PlaceCategory) => void;
  radiusM: number;
  setRadiusM: (radiusM: number) => void;
  /** Places of the kinds switched on, near each night's stop (by night number), in km order. Unranked. */
  placesNearNight: Map<number, PlaceAlongRoute[]>;
  isLoadingPlaces: boolean;
  starred: StarredPlace[];
  starredGroups: StarredByNight;
  isStarred: (placeId: string) => boolean;
  toggleStar: (place: PlaceAlongRoute | StarredPlace) => void;
}

function wholeRouteOf(route: RouteDetail, routeProfile: RouteProfile): TripStretch {
  const lengthKm = Math.max(route.distanceM, routeProfile.profile.distances_m.at(-1) ?? 0) / 1000;
  return { direction: "forward", fromKm: 0, toKm: lengthKm };
}

function isStarredPlace(place: PlaceAlongRoute | StarredPlace): place is StarredPlace {
  return "phone" in place;
}

/**
 * The v2 planner's state (PLAN A4.2): the stretch and its days, set by the person; places of the kinds they switch on
 * near each night's stop, looked up only in a window around each stop; and the places they star.
 */
export function useTripPlan(route: RouteDetail, startingPlan: StartingPlan | null = null): TripPlanState {
  const routeProfile = useRouteProfile(route.slug);
  const [changedInputs, setChangedInputs] = useState<TripInputs | null>(startingPlan?.inputs ?? null);
  const [starred, setStarred] = useState<StarredPlace[]>(startingPlan?.starred ?? []);
  const { shownCategories, toggleCategory } = useShownCategories();
  const [radiusM, setRadiusM] = useState<number>(DEFAULT_PLACES_RADIUS_M);

  const inputs = useMemo(() => {
    if (changedInputs) return changedInputs;
    if (!routeProfile) return null;
    const stretch = wholeRouteOf(route, routeProfile);
    const walkingSeconds = route.walkingSeconds ?? estimateWalkingSeconds(routeProfile.profile);
    return { ...stretch, days: evenDays(stretch, recommendedDays(walkingSeconds)) };
  }, [changedInputs, routeProfile, route]);

  const days = useMemo(
    () => (routeProfile && inputs ? dayStatsOf(routeProfile.profile, inputs) : null),
    [routeProfile, inputs],
  );

  const nightKms = useMemo(() => (inputs ? nightKmsOf(inputs.days) : []), [inputs]);
  const pathsByNight = useMemo(
    () => nightKms.map((km) => [...shownCategories].map((category) => placesPath(route.slug, radiusM, category, km))),
    [nightKms, shownCategories, radiusM, route.slug],
  );
  const { placesFor, isLoading: isLoadingPlaces } = usePlacesLookups(pathsByNight.flat());
  const placesNearNight = useMemo(
    () =>
      new Map(
        pathsByNight.map((paths, index) => [
          index + 1,
          paths.flatMap((path) => placesFor(path) ?? []).toSorted((a, b) => a.kmAlongRoute - b.kmAlongRoute),
        ]),
      ),
    [pathsByNight, placesFor],
  );

  const changeDays = (change: (stretch: TripStretch, days: TripDay[]) => TripDay[]) => {
    if (inputs) setChangedInputs({ ...inputs, days: change(inputs, inputs.days) });
  };
  const changeStretch = (stretch: TripStretch) => {
    if (!inputs) return;
    const walkingDays = walkingDaysOf(inputs.days).length;
    setChangedInputs({ ...stretch, days: withWalkingDayCount(stretch, inputs.days, walkingDays) });
  };
  const starredGroups = useMemo(() => starredByNight(inputs?.days ?? [], starred), [inputs, starred]);
  const starredIds = new Set(starred.map((place) => place.id));

  return {
    routeProfile,
    inputs,
    days,
    setWalkingDays: (walkingDays) =>
      changeDays((stretch, current) => withWalkingDayCount(stretch, current, walkingDays)),
    setDistancePerDay: (km) =>
      changeDays((stretch, current) => withWalkingDayCount(stretch, current, walkingDaysAt(stretch, km))),
    setDayEnd: (day, km) => changeDays((stretch, current) => withDayEnd(stretch, current, day, km)),
    setDayDistance: (day, km) => changeDays((stretch, current) => withDayDistance(stretch, current, day, km)),
    toggleRestAfterNight: (night) => changeDays((_stretch, current) => withRestToggled(current, night)),
    setDirection: (direction) => {
      if (inputs) changeStretch({ ...inputs, direction });
    },
    setStretch: (fromKm, toKm) => {
      if (inputs)
        changeStretch({ direction: inputs.direction, fromKm: Math.min(fromKm, toKm), toKm: Math.max(fromKm, toKm) });
    },
    shownCategories,
    toggleCategory,
    radiusM,
    setRadiusM,
    placesNearNight,
    isLoadingPlaces,
    starred,
    starredGroups,
    isStarred: (placeId) => starredIds.has(placeId),
    toggleStar: (place) =>
      setStarred((current) =>
        current.some((starredPlace) => starredPlace.id === place.id)
          ? current.filter((starredPlace) => starredPlace.id !== place.id)
          : [...current, isStarredPlace(place) ? place : starredPlaceFrom(place)],
      ),
  };
}
