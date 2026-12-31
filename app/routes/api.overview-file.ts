import { overviewFileResponse } from "~/lib/route-overview.server";

import type { Route } from "./+types/api.overview-file";

/** One of the browsing overview's files: overview/routes-<hash>.json or overview/route-lines-<hash>.geojson. */
export async function loader({ params }: Route.LoaderArgs) {
  return (
    (await overviewFileResponse(params.file)) ??
    Response.json({ error: "No such overview file" }, { status: 404, headers: { "Cache-Control": "no-store" } })
  );
}
