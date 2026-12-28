import { routeFileResponse } from "~/lib/route-file-response.server";

import type { Route } from "./+types/api.route-profile";

/** The elevation profile: heights every 25 m along the route (format in data-spike/output/seed/README.md). */
export function loader({ request, params }: Route.LoaderArgs) {
  return routeFileResponse(request, params.slug, "profile");
}
