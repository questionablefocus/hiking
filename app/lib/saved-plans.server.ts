import { env } from "cloudflare:workers";

import type { RouteDetail } from "./route-data";
import { findRouteById } from "./routes.server";
import { PLAN_VERSION, type SavedPlan, type SavePlanRequest } from "./saved-plan";
import { type DayOutline, dayOutlinesOf } from "./trip-plan";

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
  const plan: SavedPlan = {
    version: PLAN_VERSION,
    route: { id: route.id, slug: route.slug, name: route.name },
    inputs: request.inputs,
    starred: request.starred,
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

const PLAN_ID = /^[A-Za-z0-9_-]{22}$/;

/**
 * A saved plan, if there is one with this ID in the current format. Plans from the first planner aren't shown, and
 * anything that can't be a plan ID isn't looked up.
 */
export async function findSavedPlan(id: string): Promise<SavedPlan | null> {
  if (!PLAN_ID.test(id)) return null;
  const row = await env.CORE_DB.prepare("SELECT plan FROM plans WHERE id = ? AND version = ?")
    .bind(id, PLAN_VERSION)
    .first<{ plan: string }>();
  return row ? (JSON.parse(row.plan) as SavedPlan) : null;
}

export interface RenderedPlan {
  route: RouteDetail;
  days: DayOutline[];
}

/**
 * A saved plan's route and its days from the plan alone: where each starts and ends and how far. The route's profile
 * isn't read here: a whole long-distance trail's takes most of a Worker's CPU limit to parse, so the page adds each
 * day's climb and walking time in the browser. Places come only from the plan's starred snapshots, never the places
 * data. Null if the route has gone.
 */
export async function renderSavedPlan(saved: SavedPlan): Promise<RenderedPlan | null> {
  const route = await findRouteById(saved.route.id);
  return route ? { route, days: dayOutlinesOf(saved.inputs) } : null;
}
