import { env } from "cloudflare:workers";

/** Liveness check. Deploys tag each Worker version with the short commit SHA it was built from. */
export function loader() {
  const { id, tag, timestamp } = env.VERSION_METADATA;
  return Response.json(
    {
      status: "ok",
      environment: env.APP_ENVIRONMENT,
      version: { id, commit: tag || null, deployedAt: timestamp },
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
