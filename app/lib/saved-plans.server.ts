import { env } from "cloudflare:workers";

import { PLAN_ID } from "./plan-pages.server";
import { ROUTE_LENGTH_SLACK_KM } from "./plan-request.server";
import type { RouteDetail } from "./route-data";
import { findRouteById } from "./routes.server";
import { type PlanChanges, PLAN_VERSION, type SavedPlan, type SavePlanRequest } from "./saved-plan";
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
 * Saves a new plan and returns its ID, belonging to the signed-in person's account if there is one. Its owner can then
 * change it in place (`updatePlan`); a plan saved while signed out never changes.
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
  /** When it was last saved (`plans.updated_at`), which names the save a page shows. */
  updatedAt: string;
}

/**
 * A saved plan and who owns it, if there is one with this ID in the current format. Plans from the first planner
 * aren't shown, and anything that can't be a plan ID isn't looked up.
 */
export async function findStoredPlan(id: string): Promise<StoredPlan | null> {
  if (!PLAN_ID.test(id)) return null;
  const row = await env.CORE_DB.prepare(
    "SELECT plan, owner_account_id, updated_at FROM plans WHERE id = ? AND version = ?",
  )
    .bind(id, PLAN_VERSION)
    .first<{ plan: string; owner_account_id: string | null; updated_at: string }>();
  if (!row) return null;
  return { plan: JSON.parse(row.plan) as SavedPlan, ownerAccountId: row.owner_account_id, updatedAt: row.updated_at };
}

/** Who may change a plan: its owner. A plan saved while signed out has none, so nobody can. Binds the account. */
const EDITABLE_BY_ACCOUNT = "plans.owner_account_id = ?";

/** Why changes to a plan weren't saved (`api.plan.ts` says which to the editor). */
export type PlanUpdateRefusal = "gone" | "not-editor" | "changed-elsewhere" | "beyond-route";

/**
 * Replaces a plan's days and starred places, keeping its ID (and so its link), route and creation date, if this
 * account may change it, the changes were made to its latest save (`basedOn`), and they stay within its route. Gives
 * when it was saved. One row written, and no other read: D1 changes the plan in its JSON, so the Worker never parses
 * the plan saved before. Only if nothing was saved does it read why.
 */
export async function updatePlan(
  id: string,
  accountId: string,
  { inputs, starred, basedOn }: PlanChanges,
): Promise<{ updatedAt: string } | { refused: PlanUpdateRefusal }> {
  const now = new Date().toISOString();
  const { meta } = await env.CORE_DB.prepare(
    `UPDATE plans
     SET plan = json_set(plan, '$.inputs', json(?), '$.starred', json(?), '$.updatedAt', ?), updated_at = ?
     WHERE id = ? AND version = ? AND ${EDITABLE_BY_ACCOUNT} AND updated_at = ?
       AND ? <= (SELECT distance_m / 1000.0 FROM routes WHERE routes.id = plans.route_id) + ?`,
  )
    .bind(
      JSON.stringify(inputs),
      JSON.stringify(starred),
      now,
      now,
      id,
      PLAN_VERSION,
      accountId,
      basedOn,
      inputs.toKm,
      ROUTE_LENGTH_SLACK_KM,
    )
    .run();
  return meta.changes === 1 ? { updatedAt: now } : { refused: await whyNotUpdated(id, accountId, basedOn) };
}

/** Why `updatePlan` saved nothing. One row read, and one for the route. */
async function whyNotUpdated(id: string, accountId: string, basedOn: string): Promise<PlanUpdateRefusal> {
  if (!PLAN_ID.test(id)) return "gone";
  const row = await env.CORE_DB.prepare(
    `SELECT ${EDITABLE_BY_ACCOUNT} AS canEdit, plans.updated_at AS updatedAt
     FROM plans JOIN routes ON routes.id = plans.route_id
     WHERE plans.id = ? AND plans.version = ?`,
  )
    .bind(accountId, id, PLAN_VERSION)
    .first<{ canEdit: number | null; updatedAt: string }>();
  if (!row) return "gone";
  if (row.canEdit !== 1) return "not-editor";
  return row.updatedAt === basedOn ? "beyond-route" : "changed-elsewhere";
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
  /** When it was last saved. */
  updatedAt: string;
}

/** "My plans" shows at most this many, the latest saved first. */
export const MOST_OWNED_PLANS_LISTED = 200;

/**
 * The plans belonging to an account, the latest saved first. D1 reads the few fields the list shows out of each plan's JSON,
 * so the Worker never parses whole plans.
 */
export async function plansOwnedBy(ownerAccountId: string): Promise<OwnedPlan[]> {
  const { results } = await env.CORE_DB.prepare(
    `SELECT id,
       json_extract(plan, '$.route.name') AS routeName,
       json_array_length(plan, '$.inputs.days') AS dayCount,
       json_extract(plan, '$.inputs.toKm') - json_extract(plan, '$.inputs.fromKm') AS distanceKm,
       updated_at AS updatedAt
     FROM plans
     WHERE owner_account_id = ? AND version = ?
     ORDER BY updated_at DESC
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
