import { env } from "cloudflare:workers";

/** A saved plan's ID: 128 random bits in URL-safe base64, 22 characters. */
export const PLAN_ID = /^[A-Za-z0-9_-]{22}$/;

/**
 * Names the saved plan a page shows (its summary, or the planner starting from it) and which save of it, so the page
 * cache serves its kept copy only while that's still the plan's latest save: its owner can change it or delete it.
 * Never sent to browsers (workers/page-cache.ts).
 */
export const SHOWS_PLAN_HEADER = "X-Shows-Plan";

/** The `SHOWS_PLAN_HEADER` of a page showing a plan as it was saved at `updatedAt`. */
export function showsPlan(id: string, updatedAt: string): Record<typeof SHOWS_PLAN_HEADER, string> {
  return { [SHOWS_PLAN_HEADER]: `${id} ${updatedAt}` };
}

/** Whether a page's `SHOWS_PLAN_HEADER` still names the plan's latest save: it hasn't been changed or deleted since. One row read. */
export async function isLatestSave(shownPlan: string): Promise<boolean> {
  const [id, updatedAt] = shownPlan.split(" ");
  if (!PLAN_ID.test(id)) return false;
  const row = await env.CORE_DB.prepare("SELECT updated_at FROM plans WHERE id = ?")
    .bind(id)
    .first<{ updated_at: string }>();
  return row?.updated_at === updatedAt;
}

/** Whether a saved plan still exists (it hasn't been deleted). One row read. */
export async function planExists(id: string): Promise<boolean> {
  if (!PLAN_ID.test(id)) return false;
  return (await env.CORE_DB.prepare("SELECT 1 AS found FROM plans WHERE id = ?").bind(id).first()) !== null;
}
