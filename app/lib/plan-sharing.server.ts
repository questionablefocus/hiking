import { env } from "cloudflare:workers";

import { PLAN_ID } from "./plan-pages.server";
import { type Collaborator, MOST_COLLABORATORS, type PlanPerson } from "./plan-people";
import { PLAN_VERSION } from "./saved-plan";
import { newPlanId, type OwnedPlan } from "./saved-plans.server";
import { tripTitleOf } from "./trip-summary";

/**
 * Plans with others (PLAN A10c): the owner's "invite to edit" link, the people who joined by it (collaborators, who
 * edit the plan too), and the plans shared with someone. Only the owner turns the link on, off or makes a new one, and
 * removes people; a collaborator can leave. Names are display names (`plan-people.ts`), never emails.
 */

/** The people the owner invited onto the plan, in the order they joined. One read (of up to 50 rows). */
export async function collaboratorsOn(id: string): Promise<Collaborator[]> {
  const { results } = await env.CORE_DB.prepare(
    "SELECT rowid AS handle, name, joined_at AS joinedAt FROM plan_collaborators WHERE plan_id = ? ORDER BY joined_at",
  )
    .bind(id)
    .all<Collaborator>();
  return results;
}

/**
 * Turns the owner's invite link on (with a new secret, so any link shared before stops working) or off. True if it was
 * the owner's plan to change. One row written.
 */
export async function setInviteLink(id: string, ownerAccountId: string, on: boolean): Promise<boolean> {
  const { meta } = await env.CORE_DB.prepare("UPDATE plans SET invite_token = ? WHERE id = ? AND owner_account_id = ?")
    .bind(on ? newPlanId() : null, id, ownerAccountId)
    .run();
  return meta.changes === 1;
}

/** What opening an invite link comes to for the person signed in, with the plan's title to show them. */
export type InviteCheck =
  | { outcome: "can-join"; ownerName: string | null; title: string }
  | { outcome: "already-on-it" }
  | { outcome: "full"; ownerName: string | null; title: string }
  | { outcome: "not-valid" };

/** Whether `token` invites this person to the plan now: the link may have been turned off or replaced. One read. */
export async function checkInvite(id: string, token: string, accountId: string): Promise<InviteCheck> {
  if (!PLAN_ID.test(id) || !PLAN_ID.test(token)) return { outcome: "not-valid" };
  const row = await env.CORE_DB.prepare(
    `SELECT owner_name AS ownerName, owner_account_id = ? AS isOwner,
       json_extract(plan, '$.route.name') AS routeName, json_array_length(plan, '$.inputs.days') AS dayCount,
       EXISTS (SELECT 1 FROM plan_collaborators WHERE plan_id = plans.id AND account_id = ?) AS isCollaborator,
       (SELECT COUNT(*) FROM plan_collaborators WHERE plan_id = plans.id) AS collaboratorCount
     FROM plans WHERE id = ? AND version = ? AND invite_token = ?`,
  )
    .bind(accountId, accountId, id, PLAN_VERSION, token)
    .first<{
      ownerName: string | null;
      isOwner: number;
      routeName: string;
      dayCount: number;
      isCollaborator: number;
      collaboratorCount: number;
    }>();
  if (!row) return { outcome: "not-valid" };
  if (row.isOwner === 1 || row.isCollaborator === 1) return { outcome: "already-on-it" };
  const title = tripTitleOf(row.dayCount, row.routeName);
  if (row.collaboratorCount >= MOST_COLLABORATORS) return { outcome: "full", ownerName: row.ownerName, title };
  return { outcome: "can-join", ownerName: row.ownerName, title };
}

/** Whether this account collaborates on the plan. One read. */
async function isCollaboratorOn(id: string, accountId: string): Promise<boolean> {
  const row = await env.CORE_DB.prepare(
    "SELECT 1 AS found FROM plan_collaborators WHERE plan_id = ? AND account_id = ?",
  )
    .bind(id, accountId)
    .first();
  return row !== null;
}

/**
 * Joins the plan by its invite link, if the link still invites them and there's room. True once they're on it (or
 * were already). One row written, and its index entry.
 */
export async function joinPlan(id: string, token: string, person: PlanPerson): Promise<boolean> {
  if (!PLAN_ID.test(id) || !PLAN_ID.test(token)) return false;
  const { meta } = await env.CORE_DB.prepare(
    `INSERT INTO plan_collaborators (plan_id, account_id, name, joined_at)
     SELECT id, ?, ?, ? FROM plans
     WHERE id = ? AND version = ? AND invite_token = ? AND owner_account_id != ?
       AND (SELECT COUNT(*) FROM plan_collaborators WHERE plan_id = plans.id) < ?
     ON CONFLICT DO NOTHING`,
  )
    .bind(
      person.accountId,
      person.name,
      new Date().toISOString(),
      id,
      PLAN_VERSION,
      token,
      person.accountId,
      MOST_COLLABORATORS,
    )
    .run();
  return meta.changes === 1 || (await isCollaboratorOn(id, person.accountId));
}

/** Who the owner's "Remove" form names: the row, and when they joined, so a reused row number can't name someone else. */
export interface CollaboratorRef {
  handle: number;
  joinedAt: string;
}

/**
 * Takes someone off the owner's plan. If the invite link is on, it's replaced too, or they could join again with it.
 * Gives the account taken off (to disconnect them from the plan's room), or null if they weren't on it. Two rows
 * written (and the removed row's index entry).
 */
export async function removeCollaborator(
  id: string,
  ownerAccountId: string,
  { handle, joinedAt }: CollaboratorRef,
): Promise<string | null> {
  const [removal] = await env.CORE_DB.batch<{ account_id: string }>([
    env.CORE_DB.prepare(
      `DELETE FROM plan_collaborators WHERE plan_id = ? AND rowid = ? AND joined_at = ?
         AND EXISTS (SELECT 1 FROM plans WHERE id = ? AND owner_account_id = ?)
       RETURNING account_id`,
    ).bind(id, handle, joinedAt, id, ownerAccountId),
    env.CORE_DB.prepare(
      "UPDATE plans SET invite_token = ? WHERE id = ? AND owner_account_id = ? AND invite_token IS NOT NULL",
    ).bind(newPlanId(), id, ownerAccountId),
  ]);
  return removal.results[0]?.account_id ?? null;
}

/** Leaves a plan someone collaborates on. True if they were on it. */
export async function leavePlan(id: string, accountId: string): Promise<boolean> {
  const { meta } = await env.CORE_DB.prepare("DELETE FROM plan_collaborators WHERE plan_id = ? AND account_id = ?")
    .bind(id, accountId)
    .run();
  return meta.changes === 1;
}

/** A plan shared with someone, as "Shared with me" lists it. */
export interface SharedPlan extends OwnedPlan {
  ownerName: string | null;
}

/** "Shared with me" shows at most this many, the latest joined first. */
export const MOST_SHARED_PLANS_LISTED = 200;

/** The plans an account collaborates on, the latest joined first. D1 reads the few fields the list shows. */
export async function plansSharedWith(accountId: string): Promise<SharedPlan[]> {
  const { results } = await env.CORE_DB.prepare(
    `SELECT plans.id,
       json_extract(plans.plan, '$.route.name') AS routeName,
       json_array_length(plans.plan, '$.inputs.days') AS dayCount,
       json_extract(plans.plan, '$.inputs.toKm') - json_extract(plans.plan, '$.inputs.fromKm') AS distanceKm,
       plans.updated_at AS updatedAt,
       plans.owner_name AS ownerName
     FROM plan_collaborators JOIN plans ON plans.id = plan_collaborators.plan_id
     WHERE plan_collaborators.account_id = ? AND plans.version = ?
     ORDER BY plan_collaborators.joined_at DESC
     LIMIT ?`,
  )
    .bind(accountId, PLAN_VERSION, MOST_SHARED_PLANS_LISTED)
    .all<SharedPlan>();
  return results;
}
