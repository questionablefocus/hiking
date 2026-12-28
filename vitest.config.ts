import path from "node:path";

import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

// Tests run against the built Worker (`pnpm build` first), so they exercise
// the same server bundle and generated config that gets deployed.
export default defineConfig({
  plugins: [
    cloudflareTest(async () => ({
      wrangler: { configPath: "./build/server/wrangler.json" },
      remoteBindings: false,
      miniflare: {
        bindings: {
          CORE_DB_MIGRATIONS: await readD1Migrations(path.join(import.meta.dirname, "migrations/core")),
          PLACES_GB_DB_MIGRATIONS: await readD1Migrations(path.join(import.meta.dirname, "migrations/places-gb")),
        },
      },
    })),
  ],
  resolve: {
    tsconfigPaths: true,
  },
  // Lets tests import the fixture basemap archive (`?inline`) as data.
  assetsInclude: ["**/*.pmtiles"],
  test: {
    include: ["test/**/*.test.ts"],
    setupFiles: ["test/support/seed-fixtures.ts"],
  },
});
