import { env } from "cloudflare:workers";

import { PLAN_ID } from "./plan-pages.server";
import { type Collaborator, MOST_COLLABORATORS, type PlanPerson, type PlanSharing } from "./plan-people";
import { PLAN_VERSION } from "./saved-plan";
import { newPlanId, type OwnedPlan } from "./saved-plans.server";

/**
 * Plans with others (PLAN A10c): the owner's "invite to edit" link, the people who joined by it (collaborators, who
 * edit the plan too), and the plans shared with someone. Only the owner turns the link on, off or makes a new one, and
 * removes people; a collaborator can leave. Names are display names (`plan-people.ts`), never emails.
 */

/** The owner's view of who the plan is shared with, or null if it isn't theirs. Two reads: the plan, and its people. */
export async function planSharingFor(id: string, ownerAccountId: string): Promise<PlanSharing | null> {
  if (!PLAN_ID.test(id)) return null;
  const [plan, people] = await env.CORE_DB.batch([
    env.CORE_DB.prepare("SELECT invite_token FROM plans WHERE id = ? AND owner_account_id = ?").bind(
      id,
      ownerAccountId,
    ),
    env.CORE_DB.prepare(
      `SELECT rowid AS handle, name, joined_at AS joinedAt FROM plan_collaborators
       WHERE plan_id = ? AND EXISTS (SELECT 1 FROM plans WHERE id = ? AND owner_account_id = ?)
       ORDER BY joined_at`,
    ).bind(id, id, ownerAccountId),
  ]);
  const row = (plan.results as { invite_token: string | null }[])[0];
  return row ? { inviteToken: row.invite_token, collaborators: people.results as Collaborator[] } : null;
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

/** What opening an invite link comes to for the person signed in. */
export type InviteCheck =
  | { outcome: "can-join"; ownerName: string | null }
  | { outcome: "already-on-it" }
  | { outcome: "full"; ownerName: string | null }
  | { outcome: "not-valid" };

/** Whether `token` invites this person to the plan now: the link may have been turned off or replaced. One read. */
export async function checkInvite(id: string, token: string, accountId: string): Promise<InviteCheck> {
  if (!PLAN_ID.test(id) || !PLAN_ID.test(token)) return { outcome: "not-valid" };
  const row = await env.CORE_DB.prepare(
    `SELECT owner_name AS ownerName, owner_account_id = ? AS isOwner,
       EXISTS (SELECT 1 FROM plan_collaborators WHERE plan_id = plans.id AND account_id = ?) AS isCollaborator,
       (SELECT COUNT(*) FROM plan_collaborators WHERE plan_id = plans.id) AS collaboratorCount
     FROM plans WHERE id = ? AND version = ? AND invite_token = ?`,
  )
    .bind(accountId, accountId, id, PLAN_VERSION, token)
    .first<{ ownerName: string | null; isOwner: number; isCollaborator: number; collaboratorCount: number }>();
  if (!row) return { outcome: "not-valid" };
  if (row.isOwner === 1 || row.isCollaborator === 1) return { outcome: "already-on-it" };
  if (row.collaboratorCount >= MOST_COLLABORATORS) return { outcome: "full", ownerName: row.ownerName };
  return { outcome: "can-join", ownerName: row.ownerName };
}

/**
 * Joins the plan by its invite link, if the link still invites them and there's room. True once they're on it (or
 * were already). One row written, and its index entry.
 */
export async function joinPlan(id: string, token: string, person: PlanPerson): Promise<boolean> {
  if (!PLAN_ID.test(id) || !PLAN_ID.test(token)) return false;
  await env.CORE_DB.prepare(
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
  return (await checkInvite(id, token, person.accountId)).outcome === "already-on-it";
}

/** Takes someone off the owner's plan. True if they were on it. */
export async function removeCollaborator(id: string, ownerAccountId: string, handle: number): Promise<boolean> {
  const { meta } = await env.CORE_DB.prepare(
    `DELETE FROM plan_collaborators
     WHERE plan_id = ? AND rowid = ? AND EXISTS (SELECT 1 FROM plans WHERE id = ? AND owner_account_id = ?)`,
  )
    .bind(id, handle, id, ownerAccountId)
    .run();
  return meta.changes === 1;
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
