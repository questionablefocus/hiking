import { env } from "cloudflare:workers";

/**
 * Whether an account may save another change to a plan now: 60 a minute (the `PLAN_EDITS` rate limit). The editor saves
 * a couple of seconds after the last change, so even steady editing stays well under it.
 */
export async function isWithinPlanEditLimit(accountId: string): Promise<boolean> {
  const { success } = await env.PLAN_EDITS.limit({ key: accountId });
  return success;
}
