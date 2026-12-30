import { env } from "cloudflare:workers";

/** A saved plan's ID: 128 random bits in URL-safe base64, 22 characters. */
export const PLAN_ID = /^[A-Za-z0-9_-]{22}$/;

/**
 * Names the saved plan a page shows (its summary, or the planner starting from it), so the page cache serves its kept
 * copy only while the plan exists: its owner can delete it. Never sent to browsers (workers/page-cache.ts).
 */
export const SHOWS_PLAN_HEADER = "X-Shows-Plan";

/** Whether a saved plan still exists (it hasn't been deleted). One row read. */
export async function planExists(id: string): Promise<boolean> {
  if (!PLAN_ID.test(id)) return false;
  return (await env.CORE_DB.prepare("SELECT 1 AS found FROM plans WHERE id = ?").bind(id).first()) !== null;
}
