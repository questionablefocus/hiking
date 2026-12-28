import { env } from "cloudflare:workers";

/** Liveness check: environment, the commit the build came from and the deployed Worker version. */
export function loader() {
  return Response.json(
    {
      status: "ok",
      environment: env.APP_ENVIRONMENT,
      commit: import.meta.env.APP_COMMIT_SHA,
      version: { id: env.VERSION_METADATA.id, deployedAt: env.VERSION_METADATA.timestamp },
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
