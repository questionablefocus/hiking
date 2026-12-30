import { env } from "cloudflare:workers";

import { PLAN_ID } from "./plan-existence.server";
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

/**
 * Saves a new plan and returns its ID, belonging to the signed-in person's account if there is one. Plans are never
 * updated: an edit is saved as a new plan.
 */
export async function savePlan(
  request: SavePlanRequest,
  route: RouteDetail,
  ownerAccountId: string | null,
): Promise<string> {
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
    `INSERT INTO plans (id, route_id, route_slug, version, plan, created_at, updated_at, owner_account_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(id, route.id, route.slug, plan.version, JSON.stringify(plan), now, now, ownerAccountId)
    .run();
  return id;
}

export interface StoredPlan {
  plan: SavedPlan;
  /** The account it belongs to, or null for a plan saved by someone signed out. */
  ownerAccountId: string | null;
}

/**
 * A saved plan and who owns it, if there is one with this ID in the current format. Plans from the first planner
 * aren't shown, and anything that can't be a plan ID isn't looked up.
 */
export async function findStoredPlan(id: string): Promise<StoredPlan | null> {
  if (!PLAN_ID.test(id)) return null;
  const row = await env.CORE_DB.prepare("SELECT plan, owner_account_id FROM plans WHERE id = ? AND version = ?")
    .bind(id, PLAN_VERSION)
    .first<{ plan: string; owner_account_id: string | null }>();
  return row ? { plan: JSON.parse(row.plan) as SavedPlan, ownerAccountId: row.owner_account_id } : null;
}

/**
 * Copies a plan to an account ("Save a copy to My plans"), as of now, and gives the copy's ID, or null if there's no
 * such plan. The original, and whoever owns it, are untouched.
 */
export async function copyPlanTo(id: string, ownerAccountId: string): Promise<string | null> {
  if (!PLAN_ID.test(id)) return null;
  const copyId = newPlanId();
  const now = new Date().toISOString();
  const { meta } = await env.CORE_DB.prepare(
    `INSERT INTO plans (id, route_id, route_slug, version, plan, created_at, updated_at, owner_account_id)
     SELECT ?, route_id, route_slug, version, json_set(plan, '$.createdAt', ?, '$.updatedAt', ?), ?, ?, ?
     FROM plans WHERE id = ? AND version = ?`,
  )
    .bind(copyId, now, now, now, now, ownerAccountId, id, PLAN_VERSION)
    .run();
  return meta.changes === 1 ? copyId : null;
}

/**
 * Deletes a plan, if it belongs to this account, so its link stops working for everyone. True if it was deleted;
 * anyone else's plan, or one that has gone already, is left alone.
 */
export async function deleteOwnedPlan(id: string, ownerAccountId: string): Promise<boolean> {
  const { meta } = await env.CORE_DB.prepare("DELETE FROM plans WHERE id = ? AND owner_account_id = ?")
    .bind(id, ownerAccountId)
    .run();
  return meta.changes === 1;
}

/** A plan as "My plans" lists it. */
export interface OwnedPlan {
  id: string;
  routeName: string;
  /** Walking and rest days. */
  dayCount: number;
  /** The stretch of the route planned, end to end. */
  distanceKm: number;
  createdAt: string;
}

/** "My plans" shows at most this many, newest first. */
export const MOST_OWNED_PLANS_LISTED = 200;

/**
 * The plans belonging to an account, newest first. D1 reads the few fields the list shows out of each plan's JSON,
 * so the Worker never parses whole plans.
 */
export async function plansOwnedBy(ownerAccountId: string): Promise<OwnedPlan[]> {
  const { results } = await env.CORE_DB.prepare(
    `SELECT id,
       json_extract(plan, '$.route.name') AS routeName,
       json_array_length(plan, '$.inputs.days') AS dayCount,
       json_extract(plan, '$.inputs.toKm') - json_extract(plan, '$.inputs.fromKm') AS distanceKm,
       created_at AS createdAt
     FROM plans
     WHERE owner_account_id = ? AND version = ?
     ORDER BY created_at DESC
     LIMIT ?`,
  )
    .bind(ownerAccountId, PLAN_VERSION, MOST_OWNED_PLANS_LISTED)
    .all<OwnedPlan>();
  return results;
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
