import { changeSettings } from "~/lib/account-preferences.server";
import { fieldOf, preferenceChange } from "~/lib/preference-change.server";
import { settingsIn } from "~/lib/settings";

import type { Route } from "./+types/api.settings-preference";

/**
 * Keeps changed settings with a signed-in person's account (`{ "settings": { ... } }`: only the ones that changed),
 * so they follow them to any device. Settings that don't exist, or values they can't take, are left out.
 */
export async function action({ request, context }: Route.ActionArgs) {
  const { accountId, change } = await preferenceChange(
    request,
    context,
    (body) => settingsIn(fieldOf(body, "settings")),
    "the settings as an object",
  );
  await changeSettings(accountId, change);
  return new Response(null, { status: 204 });
}
