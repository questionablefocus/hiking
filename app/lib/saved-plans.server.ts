import { env } from "cloudflare:workers";

import { PLAN_ID } from "./plan-pages.server";
import type { PlanPerson } from "./plan-people";
import type { RouteDetail } from "./route-data";
import { findRouteById } from "./routes.server";
import {
  type PlanChanges,
  type PlanContent,
  PLAN_VERSION,
  ROUTE_LENGTH_SLACK_KM,
  type SavedPlan,
  type SavePlanRequest,
} from "./saved-plan";
import { type DayOutline, dayOutlinesOf } from "./trip-plan";

const PLAN_ID_BYTES = 16;

/** 128 random bits in URL-safe base64: 22 characters, unguessable. Plan IDs and invite links' secrets. */
export function newPlanId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(PLAN_ID_BYTES));
  return btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
}

/**
 * Saves a new plan and returns its ID, belonging to the signed-in person if there is one. Its owner can then change it
 * in place (`updatePlan`), and invite others to; a plan saved while signed out never changes.
 */
export async function savePlan(
  request: SavePlanRequest,
  route: RouteDetail,
  owner: PlanPerson | null,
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
    `INSERT INTO plans (id, route_id, route_slug, version, plan, created_at, updated_at, owner_account_id, owner_name)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      id,
      route.id,
      route.slug,
      plan.version,
      JSON.stringify(plan),
      now,
      now,
      owner?.accountId ?? null,
      owner?.name ?? null,
    )
    .run();
  return id;
}

export interface StoredPlan {
  plan: SavedPlan;
  /** The account it belongs to, or null for a plan saved by someone signed out. */
  ownerAccountId: string | null;
  /** The owner's name, null if they have none (or there's no owner). */
  ownerName: string | null;
  /** For a copy of a plan: whose it was ("Your copy of Alex's plan"), null if they had no name. */
  copiedFrom: { name: string | null } | null;
  /** Whether the account it was looked up for collaborates on it (was invited to edit it). */
  isCollaborator: boolean;
  /** The invite link's secret, null while it's off: only ever shown to the owner. */
  inviteToken: string | null;
  /** How many people the owner invited are on it: once there's anyone, it's edited live (PLAN A10d). */
  collaboratorCount: number;
  /** When it was last saved (`plans.updated_at`), which names the save a page shows. */
  updatedAt: string;
}

interface StoredPlanRow {
  plan: string;
  owner_account_id: string | null;
  owner_name: string | null;
  copied_from_plan_id: string | null;
  copied_from_name: string | null;
  is_collaborator: number;
  invite_token: string | null;
  collaborator_count: number;
  updated_at: string;
}

/**
 * A saved plan, who owns it, and whether `accountId` (the person looking, if signed in) collaborates on it, if there's
 * a plan with this ID in the current format. Plans from the first planner aren't shown, and anything that can't be a
 * plan ID isn't looked up. One row read (and one more to look for the collaborator).
 */
export async function findStoredPlan(id: string, accountId: string | null = null): Promise<StoredPlan | null> {
  if (!PLAN_ID.test(id)) return null;
  const row = await env.CORE_DB.prepare(
    `SELECT plan, owner_account_id, owner_name, copied_from_plan_id, copied_from_name, updated_at, invite_token,
       EXISTS (SELECT 1 FROM plan_collaborators WHERE plan_id = plans.id AND account_id = ?) AS is_collaborator,
       (SELECT COUNT(*) FROM plan_collaborators WHERE plan_id = plans.id) AS collaborator_count
     FROM plans WHERE id = ? AND version = ?`,
  )
    .bind(accountId ?? "", id, PLAN_VERSION)
    .first<StoredPlanRow>();
  if (!row) return null;
  return {
    plan: JSON.parse(row.plan) as SavedPlan,
    ownerAccountId: row.owner_account_id,
    ownerName: row.owner_name,
    copiedFrom: row.copied_from_plan_id === null ? null : { name: row.copied_from_name },
    isCollaborator: row.is_collaborator === 1,
    inviteToken: row.invite_token,
    collaboratorCount: row.collaborator_count,
    updatedAt: row.updated_at,
  };
}

/**
 * Who may change a plan: its owner and the people they invited (PLAN A10c). A plan saved while signed out has neither,
 * so nobody can. Binds the account twice.
 */
const EDITABLE_BY_ACCOUNT = `(plans.owner_account_id = ? OR EXISTS (
  SELECT 1 FROM plan_collaborators WHERE plan_collaborators.plan_id = plans.id AND plan_collaborators.account_id = ?))`;

/** Whether this account may edit the plan: its owner, or someone they invited. One read. */
export async function canEditPlan(id: string, accountId: string): Promise<boolean> {
  if (!PLAN_ID.test(id)) return false;
  const row = await env.CORE_DB.prepare(
    `SELECT 1 AS found FROM plans WHERE id = ? AND version = ? AND ${EDITABLE_BY_ACCOUNT}`,
  )
    .bind(id, PLAN_VERSION, accountId, accountId)
    .first();
  return row !== null;
}

/** Sets a plan's days, starred places and save time, in its JSON and its row, as of `now`. Binds four values. */
const SET_PLAN_CONTENT = `plan = json_set(plan, '$.inputs', json(?), '$.starred', json(?), '$.updatedAt', ?), updated_at = ?`;

function planContentBinds({ inputs, starred }: PlanContent, now: string): unknown[] {
  return [JSON.stringify(inputs), JSON.stringify(starred), now, now];
}

/** A plan as its live room holds it: its days and stars, the save they're from, and its route's length. */
export interface RoomPlan {
  content: PlanContent;
  savedAt: string;
  routeLengthKm: number;
}

/** A plan for its live room (PLAN A10d), or null if it's gone (or its route has). One read. */
export async function findPlanForRoom(id: string): Promise<RoomPlan | null> {
  const row = await env.CORE_DB.prepare(
    `SELECT plans.plan, plans.updated_at, routes.distance_m
     FROM plans
     LEFT JOIN route_aliases ON route_aliases.old_id = plans.route_id
     JOIN routes ON routes.id = coalesce(route_aliases.new_id, plans.route_id)
     WHERE plans.id = ? AND plans.version = ?`,
  )
    .bind(id, PLAN_VERSION)
    .first<{ plan: string; updated_at: string; distance_m: number }>();
  if (!row) return null;
  const { inputs, starred } = JSON.parse(row.plan) as SavedPlan;
  return { content: { inputs, starred }, savedAt: row.updated_at, routeLengthKm: row.distance_m / 1000 };
}

/**
 * Saves a live room's plan, if it's still based on the save `basedOn` (nothing else has saved it since), and gives
 * when it was saved, or null if it wasn't. One row written. The room checked who may edit when they joined.
 */
export async function savePlanFromRoom(id: string, content: PlanContent, basedOn: string): Promise<string | null> {
  const now = new Date().toISOString();
  const { meta } = await env.CORE_DB.prepare(
    `UPDATE plans SET ${SET_PLAN_CONTENT} WHERE id = ? AND version = ? AND updated_at = ?`,
  )
    .bind(...planContentBinds(content, now), id, PLAN_VERSION, basedOn)
    .run();
  return meta.changes === 1 ? now : null;
}

/** The accounts that may edit the plan now: its owner and the people they invited. One read. */
export async function editorsOf(id: string): Promise<Set<string>> {
  const { results } = await env.CORE_DB.prepare(
    `SELECT owner_account_id AS accountId FROM plans WHERE id = ? AND owner_account_id IS NOT NULL
     UNION SELECT account_id FROM plan_collaborators WHERE plan_id = ?`,
  )
    .bind(id, id)
    .all<{ accountId: string }>();
  return new Set(results.map((row) => row.accountId));
}

/** Why changes to a plan weren't saved (`api.plan.ts` says which to the editor). */
export type PlanUpdateRefusal = "gone" | "not-editor" | "shared" | "changed-elsewhere" | "beyond-route";

/**
 * Replaces a plan's days and starred places, keeping its ID (and so its link), route and creation date, if this person
 * may change it, the changes were made to its latest save (`basedOn`), and they stay within its route. Not for a plan
 * with others on it: that's edited live, and saved by its room (A10d), which mustn't have its edits overwritten. Gives when it
 * was saved. One row written, and no other read: D1 changes the plan in its JSON, so the Worker never parses the plan
 * saved before. Only if nothing was saved does it read why. An owner's save also keeps their name up to date.
 */
export async function updatePlan(
  id: string,
  editor: PlanPerson,
  { inputs, starred, basedOn }: PlanChanges,
): Promise<{ updatedAt: string } | { refused: PlanUpdateRefusal }> {
  const { accountId } = editor;
  const now = new Date().toISOString();
  const { meta } = await env.CORE_DB.prepare(
    `UPDATE plans
     SET ${SET_PLAN_CONTENT}, owner_name = CASE WHEN owner_account_id = ? THEN ? ELSE owner_name END
     WHERE id = ? AND version = ? AND ${EDITABLE_BY_ACCOUNT} AND updated_at = ?
       AND NOT EXISTS (SELECT 1 FROM plan_collaborators WHERE plan_collaborators.plan_id = plans.id)
       AND ? <= (SELECT distance_m / 1000.0 FROM routes
                 WHERE routes.id = coalesce((SELECT new_id FROM route_aliases WHERE old_id = plans.route_id), plans.route_id)) + ?`,
  )
    .bind(
      ...planContentBinds({ inputs, starred }, now),
      accountId,
      editor.name,
      id,
      PLAN_VERSION,
      accountId,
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
    `SELECT ${EDITABLE_BY_ACCOUNT} AS canEdit, plans.updated_at AS updatedAt,
       EXISTS (SELECT 1 FROM plan_collaborators WHERE plan_collaborators.plan_id = plans.id) AS isShared
     FROM plans
     LEFT JOIN route_aliases ON route_aliases.old_id = plans.route_id
     JOIN routes ON routes.id = coalesce(route_aliases.new_id, plans.route_id)
     WHERE plans.id = ? AND plans.version = ?`,
  )
    .bind(accountId, accountId, id, PLAN_VERSION)
    .first<{ canEdit: number | null; updatedAt: string; isShared: number }>();
  if (!row) return "gone";
  if (row.canEdit !== 1) return "not-editor";
  if (row.isShared === 1) return "shared";
  return row.updatedAt === basedOn ? "beyond-route" : "changed-elsewhere";
}

/**
 * Copies a plan to someone's account ("Save a copy to My plans"), as of now, noting whose it was, and gives the copy's
 * ID, or null if there's no such plan. The original, and whoever owns it, are untouched.
 */
export async function copyPlanTo(id: string, owner: PlanPerson): Promise<string | null> {
  if (!PLAN_ID.test(id)) return null;
  const copyId = newPlanId();
  const now = new Date().toISOString();
  const { meta } = await env.CORE_DB.prepare(
    `INSERT INTO plans (id, route_id, route_slug, version, plan, created_at, updated_at, owner_account_id, owner_name,
       copied_from_plan_id, copied_from_name)
     SELECT ?, route_id, route_slug, version, json_set(plan, '$.createdAt', ?, '$.updatedAt', ?), ?, ?, ?, ?, id, owner_name
     FROM plans WHERE id = ? AND version = ?`,
  )
    .bind(copyId, now, now, now, now, owner.accountId, owner.name, id, PLAN_VERSION)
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
