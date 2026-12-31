import { env } from "cloudflare:workers";

import { type ChosenSettings, settingsInJson } from "./settings";

/**
 * What an account has chosen on /settings: nothing until they choose something, or if it can't be read just now (a
 * page shouldn't fail for want of it). One row read.
 */
export async function settingsFor(accountId: string): Promise<ChosenSettings> {
  try {
    const row = await env.CORE_DB.prepare("SELECT settings FROM account_preferences WHERE account_id = ?")
      .bind(accountId)
      .first<{ settings: string }>();
    return row ? settingsInJson(row.settings) : {};
  } catch (error) {
    console.warn("Couldn't read an account's settings; starting with none", error);
    return {};
  }
}

/**
 * Keeps changed settings with an account, leaving the ones not in `change` as they were (so a page open since before
 * a change made elsewhere doesn't undo it). One row written.
 */
export async function changeSettings(accountId: string, change: ChosenSettings): Promise<void> {
  await env.CORE_DB.prepare(
    `INSERT INTO account_preferences (account_id, settings, updated_at) VALUES (?, ?, ?)
     ON CONFLICT (account_id) DO UPDATE SET
       settings = json_patch(account_preferences.settings, excluded.settings), updated_at = excluded.updated_at`,
  )
    .bind(accountId, JSON.stringify(change), new Date().toISOString())
    .run();
}
