// Runs before each test file: migrates the local databases and loads the seed routes (D1 and R2) and places (D1),
// the same data `pnpm db:seed:local` loads for development.
import { applyD1Migrations } from "cloudflare:test";
import { env } from "cloudflare:workers";

import { insertPlaces, SEED_PLACES } from "./places";
import { insertRoutes, SEED_ROUTES } from "./routes";

const seedObjectsByPath = import.meta.glob<string>("../../fixtures/seed/routes/r2/**/*", {
  query: "?raw",
  import: "default",
  eager: true,
});

async function uploadSeedObjects() {
  await Promise.all(
    Object.entries(seedObjectsByPath).map(([objectPath, body]) =>
      env.ASSETS_BUCKET.put(objectPath.split("/routes/r2/")[1], body),
    ),
  );
}

await Promise.all([
  applyD1Migrations(env.CORE_DB, env.CORE_DB_MIGRATIONS),
  applyD1Migrations(env.PLACES_GB_DB, env.PLACES_GB_DB_MIGRATIONS),
]);
await Promise.all([insertRoutes(SEED_ROUTES), insertPlaces(SEED_PLACES), uploadSeedObjects()]);
