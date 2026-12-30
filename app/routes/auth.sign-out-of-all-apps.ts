import { requireAuthClient } from "~/lib/auth.server";

import type { Route } from "./+types/auth.sign-out-of-all-apps";

/**
 * The shared sign-in's "Sign out of all apps?" page, which asks first and then comes back to hiking's home page.
 * Reached from "Sign out of all apps" once hiking's own session has ended (auth.sign-out.ts).
 */
export async function loader({ request }: Route.LoaderArgs) {
  const auth = await requireAuthClient();
  return new Response(null, {
    status: 302,
    headers: { Location: auth.signOutOfAllAppsUrl(request), "Cache-Control": "no-store" },
  });
}
