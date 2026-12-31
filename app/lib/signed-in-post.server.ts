import type { Session } from "@questionablefocus/auth-client";
import { data, type RouterContextProvider } from "react-router";

import { sessionContext } from "./session-context";

/**
 * Whether a POST comes from one of hiking's own pages. Browsers send `Origin` with every POST, so one with none, or
 * naming another site, is refused. (The session cookie is `SameSite=Lax`, but other Questionable Focus apps count as
 * the same site, so their pages' POSTs would carry it.)
 */
export function isFromThisSite(request: Request): boolean {
  return request.headers.get("Origin") === new URL(request.url).origin;
}

/**
 * The signed-in person behind a POST that changes their account's data (saving a copy, deleting a plan), which must
 * come from one of hiking's own pages; anything else is refused (403). React Router already refuses a POST naming
 * another site; this also refuses one with no `Origin`.
 */
export function requireSignedInPostFromThisSite(request: Request, context: Readonly<RouterContextProvider>): Session {
  if (!isFromThisSite(request)) throw data("Make changes from hiking's own pages.", { status: 403 });
  const session = context.get(sessionContext);
  if (!session) throw data("You've been signed out. Sign in again, then try once more.", { status: 403 });
  return session;
}
