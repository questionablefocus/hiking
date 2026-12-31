import type { Session } from "@questionablefocus/auth-client";
import { data, type RouterContextProvider } from "react-router";

import { isWithinPreferenceChangeLimit } from "./account-preferences.server";
import { requireSignedInPostFromThisSite } from "./signed-in-post.server";

/** Room for every preference there is, and then some. */
const MOST_REQUEST_BYTES = 1024;

/** The value of one field of a request's JSON body, or undefined if the body isn't a JSON object. */
function fieldOf(body: string, field: string): unknown {
  try {
    const request: unknown = JSON.parse(body);
    return typeof request === "object" && request !== null ? Reflect.get(request, field) : undefined;
  } catch {
    return undefined;
  }
}

/**
 * A signed-in person's change to their preferences, posted from hiking's own pages as `{ "<field>": ... }`: who they
 * are and the field's value, for the caller to check. Refused with a short JSON error if the body is too big (its size
 * is checked before it's read) or the account has made too many changes just now.
 */
export async function preferenceChange(
  request: Request,
  context: Readonly<RouterContextProvider>,
  field: string,
): Promise<{ session: Session; value: unknown }> {
  const session = requireSignedInPostFromThisSite(request, context);
  const declaredBytes = Number(request.headers.get("Content-Length") ?? Number.NaN);
  if (!(declaredBytes <= MOST_REQUEST_BYTES)) throw data({ error: "Send a shorter change" }, { status: 413 });
  if (!(await isWithinPreferenceChangeLimit(session.accountId))) {
    throw data({ error: "Too many changes just now" }, { status: 429 });
  }
  return { session, value: fieldOf(await request.text(), field) };
}
