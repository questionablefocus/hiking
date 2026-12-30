import { env } from "cloudflare:workers";

import { type PlaceCategory, placeCategoriesIn } from "./place-data";

/**
 * The kinds of place an account last had switched on: none until they switch one on, or if they can't be read just
 * now (a page shouldn't fail for want of them). One row read.
 */
export async function placeCategoriesFor(accountId: string): Promise<PlaceCategory[]> {
  try {
    const row = await env.CORE_DB.prepare("SELECT place_categories FROM account_preferences WHERE account_id = ?")
      .bind(accountId)
      .first<{ place_categories: string }>();
    // Only ever written as a list of categories (savePlaceCategories), so anything else is treated as none.
    return row ? (placeCategoriesIn(JSON.parse(row.place_categories)) ?? []) : [];
  } catch (error) {
    console.warn("Couldn't read an account's place categories; starting with none", error);
    return [];
  }
}

/** Saves the kinds of place an account has switched on, replacing what it had. One row written. */
export async function savePlaceCategories(accountId: string, categories: PlaceCategory[]): Promise<void> {
  await env.CORE_DB.prepare(
    `INSERT INTO account_preferences (account_id, place_categories, updated_at) VALUES (?, ?, ?)
     ON CONFLICT (account_id) DO UPDATE SET place_categories = excluded.place_categories, updated_at = excluded.updated_at`,
  )
    .bind(accountId, JSON.stringify(categories), new Date().toISOString())
    .run();
}

/** Whether an account may change its place categories again now: 30 a minute (`PREFERENCE_CHANGES`). */
export async function isWithinPreferenceChangeLimit(accountId: string): Promise<boolean> {
  const { success } = await env.PREFERENCE_CHANGES.limit({ key: accountId });
  return success;
}
