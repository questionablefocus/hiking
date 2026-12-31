import { saveSettings } from "~/lib/account-preferences.server";
import { preferenceChange } from "~/lib/preference-change.server";
import { settingsIn } from "~/lib/settings";

import type { Route } from "./+types/api.settings-preference";

/**
 * Keeps a signed-in person's settings (`{ "settings": { ... } }`, all of them, replacing what was kept) with their
 * account, so they follow them to any device. Settings that don't exist, or values they can't take, are left out.
 */
export async function action({ request, context }: Route.ActionArgs) {
  const { session, value } = await preferenceChange(request, context, "settings");
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return Response.json({ error: "Send the settings as an object" }, { status: 400 });
  }
  await saveSettings(session.accountId, settingsIn(value));
  return new Response(null, { status: 204 });
}
