import path from "node:path";

import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

const TURNSTILE_SITEVERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
/** The Turnstile token the stand-in for Cloudflare's siteverify accepts (test/saved-plans.test.ts). Any other token fails. */
const TURNSTILE_TOKEN_THAT_PASSES = "a-human";

/** Stands in for Cloudflare's Turnstile siteverify, so tests never call out. Other requests go through. */
async function outboundFetch(request: Request): Promise<Response> {
  if (request.url !== TURNSTILE_SITEVERIFY_URL) return fetch(request);
  const form = await request.formData();
  const success =
    form.get("secret") === "test-turnstile-secret" && form.get("response") === TURNSTILE_TOKEN_THAT_PASSES;
  return Response.json({ success });
}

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
          TURNSTILE_SECRET_KEY: "test-turnstile-secret",
          // Most tests change data and fetch pages again; test/page-cache.test.ts turns it on for itself.
          PAGE_CACHE: "off",
        },
        outboundService: outboundFetch,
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
