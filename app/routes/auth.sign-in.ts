import { requireAuthClient } from "~/lib/auth.server";

import type { Route } from "./+types/auth.sign-in";

/** Sends the person to the shared sign-in, to come back to `?return_to=` (a path on hiking) afterwards. */
export async function loader({ request }: Route.LoaderArgs) {
  return (await requireAuthClient()).signIn(request);
}
