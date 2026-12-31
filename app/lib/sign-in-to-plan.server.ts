import type { Session } from "@questionablefocus/auth-client";
import { redirectDocument, type RouterContextProvider } from "react-router";

import { signInPath } from "./account";
import { mustSignInToPlan } from "./auth.server";
import { sessionContext } from "./session-context";

/**
 * Making a plan needs an account wherever signing in is on (PLAN A10a): someone signed out is sent to sign in first,
 * and comes back to the page they asked for. Where it's off (production until go-live), anyone plans, as before.
 * Gives the signed-in person, or null where signing in is off.
 */
export async function requireSignInToPlan(
  request: Request,
  context: Readonly<RouterContextProvider>,
): Promise<Session | null> {
  const session = context.get(sessionContext);
  if (!(await mustSignInToPlan(session))) return session;
  // A whole-page load: signing in isn't a page, and it leaves for the shared sign-in.
  throw redirectDocument(signInPath(pagePathOf(request)), { headers: { "Cache-Control": "no-store" } });
}

/**
 * The path and query of the page a request is for. A link followed in the browser asks for the page's data
 * (`/routes/x/plan.data?_routes=…`, or `/routes/x/plan/_.data` for a path ending in a slash, as React Router names
 * them), so that's taken back to the page's own address.
 */
function pagePathOf(request: Request): string {
  const url = new URL(request.url);
  url.searchParams.delete("_routes");
  const pathname = url.pathname.replace(/\/_\.data$/, "/").replace(/\.data$/, "");
  return `${pathname}${url.search}`;
}
