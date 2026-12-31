import { env } from "cloudflare:workers";

/** Who's making a plan: a signed-in account, or (only where signing in is off) someone signed out, by IP address. */
export type PlanCreator = { accountId: string } | { ip: string | null };

/**
 * Whether someone may save another plan now: 10 a minute (the `PLAN_CREATIONS` rate limit), counted per account for
 * a signed-in person's saves and copies, and per IP address for anyone else's saves.
 */
export async function isWithinPlanCreationLimit(who: PlanCreator): Promise<boolean> {
  const key = "accountId" in who ? `account:${who.accountId}` : (who.ip ?? "unknown");
  const { success } = await env.PLAN_CREATIONS.limit({ key });
  return success;
}
