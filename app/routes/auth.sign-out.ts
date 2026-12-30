import { requireAuthClient } from "~/lib/auth.server";

import type { Route } from "./+types/auth.sign-out";

/** Signs out of hiking, from the account menu's POST, and goes back to the page it came from (`return_to`). */
export async function action({ request }: Route.ActionArgs) {
  const auth = await requireAuthClient();
  const returnTo = (await request.formData()).get("return_to");
  return auth.signOut(request, { redirectTo: typeof returnTo === "string" ? returnTo : undefined });
}

/** Signing out is a POST from hiking's own pages: anything else isn't allowed. */
export function loader(): never {
  throw new Response("Sign out with the account menu's button", { status: 405, headers: { Allow: "POST" } });
}
