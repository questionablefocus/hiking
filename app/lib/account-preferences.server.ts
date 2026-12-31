import { env } from "cloudflare:workers";

import { type PlaceCategory, placeCategoriesIn } from "./place-data";
import { type ChosenSettings, settingsInJson } from "./settings";

/** What an account has chosen to keep: the kinds of place it last had on (A9c), and its settings (A11). */
export interface AccountPreferences {
  placeCategories: PlaceCategory[];
  settings: ChosenSettings;
}

const NOTHING_CHOSEN: AccountPreferences = { placeCategories: [], settings: {} };

/** The kinds of place in the JSON column written by savePlaceCategories; anything unreadable counts as none. */
function placeCategoriesInJson(json: string): PlaceCategory[] {
  try {
    return placeCategoriesIn(JSON.parse(json)) ?? [];
  } catch {
    return [];
  }
}

/**
 * An account's preferences: nothing chosen until they choose something, or if they can't be read just now (a page
 * shouldn't fail for want of them). One row read.
 */
export async function preferencesFor(accountId: string): Promise<AccountPreferences> {
  try {
    const row = await env.CORE_DB.prepare(
      "SELECT place_categories, settings FROM account_preferences WHERE account_id = ?",
    )
      .bind(accountId)
      .first<{ place_categories: string; settings: string }>();
    if (!row) return NOTHING_CHOSEN;
    return {
      placeCategories: placeCategoriesInJson(row.place_categories),
      settings: settingsInJson(row.settings),
    };
  } catch (error) {
    console.warn("Couldn't read an account's preferences; starting with none", error);
    return NOTHING_CHOSEN;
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

/**
 * Keeps changed settings with an account, leaving the ones not in `change` as they were (so a page open since before
 * a change made elsewhere doesn't undo it). One row written.
 */
export async function changeSettings(accountId: string, change: ChosenSettings): Promise<void> {
  await env.CORE_DB.prepare(
    `INSERT INTO account_preferences (account_id, place_categories, settings, updated_at) VALUES (?, '[]', ?, ?)
     ON CONFLICT (account_id) DO UPDATE SET
       settings = json_patch(account_preferences.settings, excluded.settings), updated_at = excluded.updated_at`,
  )
    .bind(accountId, JSON.stringify(change), new Date().toISOString())
    .run();
}
