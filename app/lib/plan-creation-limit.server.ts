import { env } from "cloudflare:workers";

/**
 * Whether someone may save another plan now: 10 a minute (the `PLAN_CREATIONS` rate limit), counted per IP address
 * for saves, and per account for copies to My plans.
 */
export async function isWithinPlanCreationLimit(who: { ip: string | null } | { accountId: string }): Promise<boolean> {
  const key = "accountId" in who ? `account:${who.accountId}` : (who.ip ?? "unknown");
  const { success } = await env.PLAN_CREATIONS.limit({ key });
  return success;
}
