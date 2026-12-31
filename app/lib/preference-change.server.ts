import { env } from "cloudflare:workers";
import type { RouterContextProvider } from "react-router";

import { requireSignedInPostFromThisSite } from "./signed-in-post.server";

/** Room for every preference there is, and then some. */
const MOST_REQUEST_BYTES = 1024;

function refused(status: number, error: string): Response {
  return Response.json({ error }, { status });
}

function parsedJson(body: string): unknown {
  try {
    return JSON.parse(body);
  } catch {
    return undefined;
  }
}

/** One field of a JSON object, or undefined if `body` isn't an object. */
export function fieldOf(body: unknown, field: string): unknown {
  return typeof body === "object" && body !== null ? Reflect.get(body, field) : undefined;
}

/**
 * A signed-in person's change to their preferences, posted as JSON from hiking's own pages: their account and the
 * change `readChange` finds in the body. Anything else is refused with a short JSON error, thrown for the action to
 * return: from elsewhere or signed out (403), a body too big (413, checked before it's read), too many changes just
 * now (429: 30 a minute per account, `PREFERENCE_CHANGES`), or no change `readChange` can read (400, saying `expected`).
 */
export async function preferenceChange<Change>(
  request: Request,
  context: Readonly<RouterContextProvider>,
  readChange: (body: unknown) => Change | null,
  expected: string,
): Promise<{ accountId: string; change: Change }> {
  const { accountId } = requireSignedInPostFromThisSite(request, context);
  const declaredBytes = Number(request.headers.get("Content-Length") ?? Number.NaN);
  if (!(declaredBytes <= MOST_REQUEST_BYTES)) throw refused(413, "Send a shorter change");
  const { success: isWithinLimit } = await env.PREFERENCE_CHANGES.limit({ key: accountId });
  if (!isWithinLimit) throw refused(429, "Too many changes just now");
  const change = readChange(parsedJson(await request.text()));
  if (change === null) throw refused(400, `Send ${expected}`);
  return { accountId, change };
}
