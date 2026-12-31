import { savePlaceCategories } from "~/lib/account-preferences.server";
import { placeCategoriesIn } from "~/lib/place-data";
import { preferenceChange } from "~/lib/preference-change.server";

import type { Route } from "./+types/api.place-categories-preference";

/**
 * Remembers the kinds of place a signed-in person has switched on (`{ "placeCategories": [...] }`), so any page, on any
 * device, opens with them on. Unknown kinds are left out.
 */
export async function action({ request, context }: Route.ActionArgs) {
  const { session, value } = await preferenceChange(request, context, "placeCategories");
  const categories = placeCategoriesIn(value);
  if (!categories) return Response.json({ error: "Send the place categories as a list" }, { status: 400 });
  await savePlaceCategories(session.accountId, categories);
  return new Response(null, { status: 204 });
}
