import { useCallback, useMemo, useState } from "react";

import { type PlanEdit, withEdit } from "./live-plan";
import { NEAR_POINT_WINDOW_M, placeCategoriesAlong, type PlaceAlongRoute, type PlaceCategory } from "./place-data";
import type { RouteDetail } from "./route-data";
import type { PlanContent } from "./saved-plan";
import type { Settings } from "./settings";
import {
  type DayStats,
  dayStatsOf,
  evenDays,
  nightKmsOf,
  SHORTEST_DAY_KM,
  type StarredByNight,
  starredByNight,
  type StarredPlace,
  starredPlaceFrom,
  type TripDay,
  type TripInputs,
  walkingDaysAt,
  walkingDaysOf,
  withDayDistance,
  withRestToggled,
  withWalkingDayCount,
} from "./trip-plan";
import { type Direction, type TripStretch, tripTrack } from "./trip-track";
import { placesPath } from "./use-places-along-route";
import { usePlacesLookups } from "./use-places-lookups";
import type { RouteProfile } from "./use-route-profile";
import { useSettings } from "./use-settings";
import { estimateWalkingSeconds, recommendedDays } from "./walking-time";

export interface TripPlanState {
  inputs: TripInputs;
  days: DayStats[];
  setWalkingDays: (walkingDays: number) => void;
  setDistancePerDay: (km: number) => void;
  /** Sets how far a walking day goes (re-splitting the days after it). */
  setDayDistance: (walkingDayNumber: number, km: number) => void;
  toggleRestAfterNight: (night: number) => void;
  setDirection: (direction: Direction) => void;
  setStretch: (fromKm: number, toKm: number) => void;
  /** Kinds of place to show near each night's stop. None to start with (PLAN A3.1). */
  shownCategories: ReadonlySet<PlaceCategory>;
  toggleCategory: (category: PlaceCategory) => void;
  radiusM: number;
  setRadiusM: (radiusM: number) => void;
  /**
   * Places of the kinds switched on within NEAR_POINT_WINDOW_M of each night's stop (by night number), in km order,
   * unranked, as they'd be kept if starred. Looked up only for nights in view (setNightInView), and kept once found;
   * a night not looked up yet for every kind switched on has no entry.
   */
  placesNearNight: Map<number, StarredPlace[]>;
  /** Says a night's stop is in view (or nearly), so its places are looked up, or no longer is. */
  setNightInView: (night: number, isInView: boolean) => void;
  /** The same places, each once, for the map. */
  placesOnMap: PlaceAlongRoute[];
  hasFailedPlaces: boolean;
  starred: StarredPlace[];
  starredGroups: StarredByNight;
  isStarred: (placeId: string) => boolean;
  toggleStar: (place: StarredPlace) => void;
  /** Takes in someone else's change to the plan (live co-editing): theirs replaces the trip, or stars a place, or not. */
  applyEdit: (edit: PlanEdit) => void;
  /** Takes in the plan as everyone else has it (live co-editing, on joining). */
  replaceContent: (content: PlanContent) => void;
}

function wholeRouteOf(route: RouteDetail, routeProfile: RouteProfile): TripStretch {
  const lengthKm = Math.max(route.distanceM, routeProfile.profile.distances_m.at(-1) ?? 0) / 1000;
  return { direction: "forward", fromKm: 0, toKm: lengthKm };
}

type NewPlanSettings = Pick<Settings, "newPlanDays" | "usualDayDistanceM">;

/**
 * How many walking days a stretch takes as someone usually plans (settings): at their usual distance a day, or else in
 * the route's recommended days for that stretch. The whole route uses the route's own walking time.
 */
function usualWalkingDaysFor(
  stretch: TripStretch,
  route: RouteDetail,
  routeProfile: RouteProfile,
  { newPlanDays, usualDayDistanceM }: NewPlanSettings,
): number {
  if (newPlanDays === "usualDistance") return walkingDaysAt(stretch, usualDayDistanceM / 1000);
  const wholeRoute = wholeRouteOf(route, routeProfile);
  const isWholeRoute = stretch.fromKm <= 0 && stretch.toKm >= wholeRoute.toKm;
  const walkingSeconds = isWholeRoute
    ? (route.walkingSeconds ?? estimateWalkingSeconds(routeProfile.profile))
    : (tripTrack(routeProfile.profile, stretch).seconds.at(-1) ?? 0);
  return recommendedDays(walkingSeconds);
}

/** A new plan: the whole route, split into as many days as someone usually plans (settings). */
function defaultInputsFor(route: RouteDetail, routeProfile: RouteProfile, settings: NewPlanSettings): TripInputs {
  const stretch = wholeRouteOf(route, routeProfile);
  return { ...stretch, days: evenDays(stretch, usualWalkingDaysFor(stretch, route, routeProfile, settings)) };
}

/** The nights whose stops are in view, or nearly: only their places are looked up. */
function useNightsInView() {
  const [nightsInView, setNightsInView] = useState<ReadonlySet<number>>(new Set());
  const setNightInView = useCallback((night: number, isInView: boolean) => {
    setNightsInView((current) => {
      if (current.has(night) === isInView) return current;
      const next = new Set(current);
      if (isInView) next.add(night);
      else next.delete(night);
      return next;
    });
  }, []);
  return { nightsInView, setNightInView };
}

/**
 * Each night's places-API paths (one per kind switched on) and the places they found, kept to those near the
 * night's exact stop: a lookup's window is centred on the stop rounded to 0.5 km, so it can reach a little further.
 * Only the nights in view are looked up, so a trip of 150 nights asks for a screenful at a time; places found for
 * other nights (scrolled past, or before the days changed) still show.
 */
/**
 * The kinds of place to show near each night, and how far from the route: starting with those chosen for nights in
 * settings that the route can have; a change here is for this plan alone.
 */
function usePlacesShownNearNights(countries: readonly string[]) {
  const [{ nightPlaceCategories, placesRadiusM }] = useSettings();
  const [shownCategories, setShownCategories] = useState<ReadonlySet<PlaceCategory>>(
    () => new Set(placeCategoriesAlong(countries, nightPlaceCategories)),
  );
  const [radiusM, setRadiusM] = useState<number>(placesRadiusM);
  function toggleCategory(category: PlaceCategory) {
    const next = new Set(shownCategories);
    if (next.has(category)) next.delete(category);
    else next.add(category);
    setShownCategories(next);
  }
  return { shownCategories, toggleCategory, radiusM, setRadiusM };
}

function usePlacesNearNights(route: RouteDetail, inputs: TripInputs) {
  const { slug } = route;
  const { shownCategories, toggleCategory, radiusM, setRadiusM } = usePlacesShownNearNights(route.countries);
  const { nightsInView, setNightInView } = useNightsInView();
  const nightKms = useMemo(() => nightKmsOf(inputs.days), [inputs]);
  const pathsByNight = useMemo(
    () => nightKms.map((km) => [...shownCategories].map((category) => placesPath(slug, radiusM, category, km))),
    [nightKms, shownCategories, radiusM, slug],
  );
  const pathsInView = useMemo(
    () => [...new Set(pathsByNight.filter((_, index) => nightsInView.has(index + 1)).flat())],
    [pathsByNight, nightsInView],
  );
  const { placesFor, hasFailed } = usePlacesLookups(pathsInView);
  // A night's places, once every kind switched on has been looked up for it; undefined until then.
  const foundByNight = useMemo(
    () =>
      pathsByNight.map((paths, index) => {
        const answers = paths.map(placesFor);
        if (answers.some((places) => places === undefined)) return undefined;
        return answers
          .flatMap((places) => places ?? [])
          .filter((place) => Math.abs(place.kmAlongRoute - nightKms[index]) * 1000 <= NEAR_POINT_WINDOW_M)
          .toSorted((a, b) => a.kmAlongRoute - b.kmAlongRoute);
      }),
    [pathsByNight, placesFor, nightKms],
  );
  const placesNearNight = useMemo(
    () =>
      new Map(
        foundByNight.flatMap((places, index) => (places ? [[index + 1, places.map(starredPlaceFrom)] as const] : [])),
      ),
    [foundByNight],
  );
  const placesOnMap = useMemo(
    () => [...new Map(foundByNight.flatMap((places) => places ?? []).map((place) => [place.id, place])).values()],
    [foundByNight],
  );
  return {
    shownCategories,
    toggleCategory,
    radiusM,
    setRadiusM,
    placesNearNight,
    setNightInView,
    placesOnMap,
    hasFailed,
  };
}

/**
 * The planner's state (PLAN A4.2), once the route's profile has loaded: the stretch and its days, set by the
 * person; places of the kinds they switch on near each night's stop; and the places they star.
 */
export function useTripPlan(
  route: RouteDetail,
  routeProfile: RouteProfile,
  /** A plan to start from: a saved plan being edited, in place or as a copy, or a kept draft. */
  startingPlan: PlanContent | null,
): TripPlanState {
  // Taken once, as the plan opens: a setting changed meanwhile (in another tab) doesn't re-split it.
  const [settings] = useSettings();
  const [newPlanSettings] = useState(settings);
  const [changedInputs, setChangedInputs] = useState<TripInputs | null>(startingPlan?.inputs ?? null);
  const [starred, setStarred] = useState<StarredPlace[]>(startingPlan?.starred ?? []);
  const inputs = useMemo(
    () => changedInputs ?? defaultInputsFor(route, routeProfile, newPlanSettings),
    [changedInputs, route, routeProfile, newPlanSettings],
  );
  const days = useMemo(() => dayStatsOf(routeProfile.profile, inputs), [routeProfile, inputs]);
  const places = usePlacesNearNights(route, inputs);
  const starredGroups = useMemo(() => starredByNight(inputs.days, starred), [inputs, starred]);
  const starredIds = new Set(starred.map((place) => place.id));

  const changeDays = (change: (stretch: TripStretch, days: TripDay[]) => TripDay[]) =>
    setChangedInputs({ ...inputs, days: change(inputs, inputs.days) });
  // The same stretch walked the other way keeps its number of days.
  const changeDirection = (direction: Direction) => {
    const stretch = { ...inputs, direction };
    setChangedInputs({
      ...stretch,
      days: withWalkingDayCount(stretch, inputs.days, walkingDaysOf(inputs.days).length),
    });
  };
  // A new stretch is planned as someone usually plans (settings), keeping its rest days where they still fit.
  const changeStretch = (stretch: TripStretch) => {
    const walkingDays = usualWalkingDaysFor(stretch, route, routeProfile, newPlanSettings);
    setChangedInputs({ ...stretch, days: withWalkingDayCount(stretch, inputs.days, walkingDays) });
  };

  return {
    inputs,
    days,
    setWalkingDays: (walkingDays) =>
      changeDays((stretch, current) => withWalkingDayCount(stretch, current, walkingDays)),
    setDistancePerDay: (km) =>
      changeDays((stretch, current) => withWalkingDayCount(stretch, current, walkingDaysAt(stretch, km))),
    setDayDistance: (day, km) => changeDays((stretch, current) => withDayDistance(stretch, current, day, km)),
    toggleRestAfterNight: (night) => changeDays((_stretch, current) => withRestToggled(current, night)),
    setDirection: changeDirection,
    setStretch: (fromKm, toKm) => {
      // A stretch needs some length to split; a start and finish picked at the same point are ignored.
      if (Math.abs(toKm - fromKm) < SHORTEST_DAY_KM) return;
      changeStretch({ direction: inputs.direction, fromKm: Math.min(fromKm, toKm), toKm: Math.max(fromKm, toKm) });
    },
    shownCategories: places.shownCategories,
    toggleCategory: places.toggleCategory,
    radiusM: places.radiusM,
    setRadiusM: places.setRadiusM,
    placesNearNight: places.placesNearNight,
    setNightInView: places.setNightInView,
    placesOnMap: places.placesOnMap,
    hasFailedPlaces: places.hasFailed,
    starred,
    starredGroups,
    isStarred: (placeId) => starredIds.has(placeId),
    toggleStar: (place) =>
      setStarred((current) =>
        current.some((starredPlace) => starredPlace.id === place.id)
          ? current.filter((starredPlace) => starredPlace.id !== place.id)
          : [...current, place],
      ),
    applyEdit: (edit) => {
      if (edit.type === "inputs") setChangedInputs(edit.inputs);
      else setStarred((current) => withEdit({ inputs, starred: current }, edit).starred);
    },
    replaceContent: (content) => {
      setChangedInputs(content.inputs);
      setStarred(content.starred);
    },
  };
}
