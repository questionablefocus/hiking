import { requireAuthClient } from "~/lib/auth.server";

import type { Route } from "./+types/auth.sign-out-of-all-apps";

/**
 * "Sign out of all apps", from the account menu's POST: signs out of hiking at once, then goes to the shared sign-in's
 * "Sign out of all Questionable Focus apps?" page, which comes back to hiking's home page.
 */
export async function action({ request }: Route.ActionArgs) {
  return (await requireAuthClient()).signOutOfAllApps(request);
}

/** Signing out is a POST from hiking's own pages: anything else isn't allowed. */
export function loader(): never {
  throw new Response("Sign out with the account menu's button", { status: 405, headers: { Allow: "POST" } });
}
