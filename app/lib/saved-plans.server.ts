import { env } from "cloudflare:workers";

import { PLACE_CATEGORIES, type PlaceAlongRoute } from "./place-data";
import { findPlacesAlongRoute } from "./places-along-route.server";
import type { RouteDetail } from "./route-data";
import { findRouteById, findRouteFiles, readRouteProfile } from "./routes.server";
import type { SavedPlanV1, SavePlanRequest } from "./saved-plan";
import { type PlaceOnTrip, planTrip, type TripInputs, type TripPlan } from "./trip-planner";

const PLAN_ID_BYTES = 16;

/** 128 random bits in URL-safe base64: 22 characters, unguessable. */
function newPlanId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(PLAN_ID_BYTES));
  return btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
}

/** Saves a new plan and returns its ID. Plans are never updated: an edit is saved as a new plan. */
export async function savePlan(request: SavePlanRequest, route: RouteDetail): Promise<string> {
  const id = newPlanId();
  const now = new Date().toISOString();
  const plan: SavedPlanV1 = {
    version: 1,
    route: { id: route.id, slug: route.slug, name: route.name },
    inputs: request.inputs,
    overnights: request.overnights,
    createdAt: now,
    updatedAt: now,
  };
  await env.CORE_DB.prepare(
    `INSERT INTO plans (id, route_id, route_slug, version, plan, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(id, route.id, route.slug, plan.version, JSON.stringify(plan), now, now)
    .run();
  return id;
}

export async function findSavedPlan(id: string): Promise<SavedPlanV1 | null> {
  const row = await env.CORE_DB.prepare("SELECT plan FROM plans WHERE id = ?").bind(id).first<{ plan: string }>();
  return row ? (JSON.parse(row.plan) as SavedPlanV1) : null;
}

/** A saved night's place as the planner sees places, for when it's no longer in the places data. */
function placeFromSnapshot({ place, website, osmUrl, km, distanceOffRouteM }: PlaceOnTrip): PlaceAlongRoute {
  return { ...place, website, osmUrl, kmAlongRoute: km, distanceOffRouteM, attributes: {} };
}

/** Ends every night at the place it was saved with, so the plan reads as it did when it was shared. */
function inputsWithSavedNights(saved: SavedPlanV1): TripInputs {
  const savedNights = Object.fromEntries(
    Object.entries(saved.overnights).map(([night, stop]) => [
      night,
      { kind: "place" as const, placeId: stop.place.id },
    ]),
  );
  return { ...saved.inputs, dayEnds: { ...saved.inputs.dayEnds, ...savedNights } };
}

export interface RenderedPlan {
  route: RouteDetail;
  plan: TripPlan;
}

/**
 * Works a saved plan out again from its inputs, today's profile and places, with each night at its saved place
 * (or that place's snapshot, if it has gone from the data). Null if the route has gone.
 */
export async function renderSavedPlan(saved: SavedPlanV1): Promise<RenderedPlan | null> {
  const route = await findRouteById(saved.route.id);
  const files = route ? await findRouteFiles(route.slug) : null;
  if (!route || !files) return null;
  const [profile, places] = await Promise.all([
    readRouteProfile(files.profileKey),
    findPlacesAlongRoute(files, { radiusM: saved.inputs.rules.maxOffRouteM, categories: [...PLACE_CATEGORIES] }),
  ]);
  if (!profile) return null;
  const knownIds = new Set((places ?? []).map((place) => place.id));
  const missingNights = Object.values(saved.overnights).filter((stop) => !knownIds.has(stop.place.id));
  const allPlaces = [...(places ?? []), ...missingNights.map(placeFromSnapshot)];
  return { route, plan: planTrip(profile, allPlaces, inputsWithSavedNights(saved)) };
}
