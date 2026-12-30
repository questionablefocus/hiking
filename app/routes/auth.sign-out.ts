import { requireAuthClient } from "~/lib/auth.server";

import type { Route } from "./+types/auth.sign-out";

/** Where "Sign out of all apps" goes once hiking's own session has ended. */
const ON_TO_SIGN_OUT_OF_ALL_APPS = "/auth/sign-out-of-all-apps";

/**
 * Signs out of hiking, from the account menu's POST, and goes back to the page it came from (`return_to`). With
 * `everywhere`, it goes on to sign out of all Questionable Focus apps: hiking's own session ends first, or it would
 * last until its next check with the auth service, up to 15 minutes.
 */
export async function action({ request }: Route.ActionArgs) {
  const auth = await requireAuthClient();
  const form = await request.formData();
  const returnTo = form.get("return_to");
  const redirectTo = form.get("everywhere") === "yes" ? ON_TO_SIGN_OUT_OF_ALL_APPS : returnTo;
  return auth.signOut(request, { redirectTo: typeof redirectTo === "string" ? redirectTo : undefined });
}
