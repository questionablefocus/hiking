import { env } from "cloudflare:workers";

import type { PlanPerson } from "./plan-people";

/** Who's making a plan: someone signed in, or (only where signing in is off) someone signed out, by IP address. */
export type PlanCreator = PlanPerson | { ip: string | null };

/**
 * Whether someone may save another plan now: 10 a minute (the `PLAN_CREATIONS` rate limit), counted per account for
 * a signed-in person's saves and copies, and per IP address for anyone else's saves.
 */
export async function isWithinPlanCreationLimit(who: { accountId: string } | { ip: string | null }): Promise<boolean> {
  const key = "accountId" in who ? `account:${who.accountId}` : (who.ip ?? "unknown");
  const { success } = await env.PLAN_CREATIONS.limit({ key });
  return success;
}
