import { isWithinPreferenceChangeLimit, savePlaceCategories } from "~/lib/place-category-preferences.server";
import { type PlaceCategory, placeCategoriesIn } from "~/lib/place-data";
import { requireSignedInPostFromThisSite } from "~/lib/signed-in-post.server";

import type { Route } from "./+types/api.place-categories-preference";

/** Room for every kind of place's name, and then some. */
const MOST_REQUEST_BYTES = 1024;

function error(status: number, message: string): Response {
  return Response.json({ error: message }, { status });
}

/** The categories in a request's JSON body (`{ "placeCategories": [...] }`), or null if it isn't that shape. */
function placeCategoriesRequested(body: string): PlaceCategory[] | null {
  try {
    const request: unknown = JSON.parse(body);
    return typeof request === "object" && request !== null
      ? placeCategoriesIn(Reflect.get(request, "placeCategories"))
      : null;
  } catch {
    return null;
  }
}

/**
 * Remembers the kinds of place a signed-in person has switched on, so any page, on any device, opens with them on.
 * Unknown kinds are left out. Only from hiking's own pages, with a small body (its size is checked before it's read),
 * and a few changes a minute.
 */
export async function action({ request, context }: Route.ActionArgs) {
  const session = requireSignedInPostFromThisSite(request, context);
  const declaredBytes = Number(request.headers.get("Content-Length") ?? Number.NaN);
  if (!(declaredBytes <= MOST_REQUEST_BYTES)) return error(413, "Send a short list of place categories");
  if (!(await isWithinPreferenceChangeLimit(session.accountId))) return error(429, "Too many changes just now");
  const categories = placeCategoriesRequested(await request.text());
  if (!categories) return error(400, "Send the place categories as a list");
  await savePlaceCategories(session.accountId, categories);
  return new Response(null, { status: 204 });
}
