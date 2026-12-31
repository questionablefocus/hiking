import { env } from "cloudflare:workers";

import { type PlaceCategory, placeCategoriesIn } from "./place-data";
import { type Settings, settingsIn } from "./settings";

/** What an account has chosen to keep: the kinds of place it last had on (A9c), and its settings (A11). */
export interface AccountPreferences {
  placeCategories: PlaceCategory[];
  settings: Settings;
}

const NOTHING_CHOSEN: AccountPreferences = { placeCategories: [], settings: {} };

/** Reads a JSON column written only by this module; anything unreadable counts as nothing chosen. */
function parsedJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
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
      placeCategories: placeCategoriesIn(parsedJson(row.place_categories)) ?? [],
      settings: settingsIn(parsedJson(row.settings)),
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

/** Saves an account's settings, replacing what it had. One row written. */
export async function saveSettings(accountId: string, settings: Settings): Promise<void> {
  await env.CORE_DB.prepare(
    `INSERT INTO account_preferences (account_id, place_categories, settings, updated_at) VALUES (?, '[]', ?, ?)
     ON CONFLICT (account_id) DO UPDATE SET settings = excluded.settings, updated_at = excluded.updated_at`,
  )
    .bind(accountId, JSON.stringify(settings), new Date().toISOString())
    .run();
}

/** Whether an account may change its preferences again now: 30 a minute (`PREFERENCE_CHANGES`). */
export async function isWithinPreferenceChangeLimit(accountId: string): Promise<boolean> {
  const { success } = await env.PREFERENCE_CHANGES.limit({ key: accountId });
  return success;
}
