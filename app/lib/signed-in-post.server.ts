import type { Session } from "@questionablefocus/auth-client";
import { data, type RouterContextProvider } from "react-router";

import { sessionContext } from "./session-context";

/**
 * The signed-in person behind a POST that changes their account's data (saving a copy, deleting a plan), which must
 * come from one of hiking's own pages; anything else is refused (403). Browsers send `Origin` with every POST: React
 * Router already refuses one naming another site, and this also refuses a POST with none. (The session cookie is
 * `SameSite=Lax`, so another site's POSTs don't carry it anyway.)
 */
export function requireSignedInPostFromThisSite(request: Request, context: Readonly<RouterContextProvider>): Session {
  if (request.headers.get("Origin") !== new URL(request.url).origin) {
    throw data("Make changes from hiking's own pages.", { status: 403 });
  }
  const session = context.get(sessionContext);
  if (!session) throw data("You've been signed out. Sign in again, then try once more.", { status: 403 });
  return session;
}
