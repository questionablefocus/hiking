// Runs before each test file: migrates the local core database and loads the seed routes into D1 and R2,
// the same data `pnpm db:seed:local` loads for development.
import { applyD1Migrations } from "cloudflare:test";
import { env } from "cloudflare:workers";

import seedRoutes from "../../data-spike/output/seed/routes.json";
import { insertRoutes } from "./routes";

const seedObjectsByPath = import.meta.glob<string>("../../data-spike/output/seed/r2/**/*", {
  query: "?raw",
  import: "default",
  eager: true,
});

async function uploadSeedObjects() {
  await Promise.all(
    Object.entries(seedObjectsByPath).map(([objectPath, body]) =>
      env.ASSETS_BUCKET.put(objectPath.split("/seed/r2/")[1], body),
    ),
  );
}

await applyD1Migrations(env.CORE_DB, env.CORE_DB_MIGRATIONS);
await Promise.all([insertRoutes(seedRoutes), uploadSeedObjects()]);
