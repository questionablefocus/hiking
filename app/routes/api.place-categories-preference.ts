import { savePlaceCategories } from "~/lib/account-preferences.server";
import { placeCategoriesIn } from "~/lib/place-data";
import { fieldOf, preferenceChange } from "~/lib/preference-change.server";

import type { Route } from "./+types/api.place-categories-preference";

/**
 * Remembers the kinds of place a signed-in person has switched on (`{ "placeCategories": [...] }`), so any page, on any
 * device, opens with them on. Unknown kinds are left out.
 */
export async function action({ request, context }: Route.ActionArgs) {
  const { accountId, change } = await preferenceChange(
    request,
    context,
    (body) => placeCategoriesIn(fieldOf(body, "placeCategories")),
    "the place categories as a list",
  );
  await savePlaceCategories(accountId, change);
  return new Response(null, { status: 204 });
}
