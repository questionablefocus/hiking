import { generateKeyPairSync } from "node:crypto";
import path from "node:path";

import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

import { TEST_APP } from "./test/fake-issuer-app";

const TURNSTILE_SITEVERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
/** The Turnstile token the stand-in for Cloudflare's siteverify accepts (test/saved-plans.test.ts). Any other token fails. */
const TURNSTILE_TOKEN_THAT_PASSES = "a-human";

/** A stand-in Cloudflare Access team for the admin tests (test/admin-access.test.ts), with a key pair made per run. */
const TEST_ACCESS_TEAM_DOMAIN = "hiking-test.cloudflareaccess.com";
const TEST_ACCESS_SIGNING_KEY_ID = "test-signing-key";
const testAccessKeyPair = generateKeyPairSync("rsa", { modulusLength: 2048 });
const testAccessSigningKeys = {
  keys: [
    {
      ...testAccessKeyPair.publicKey.export({ format: "jwk" }),
      kid: TEST_ACCESS_SIGNING_KEY_ID,
      alg: "RS256",
      use: "sig",
    },
  ],
};

/**
 * Sends one of the Worker's requests on from Node, as it is: the fake auth service (test/fake-issuer-setup.ts) is
 * the only other server the tests reach. Redirects go back to the Worker, which follows them or not as it asked.
 */
async function passedOn(request: Request): Promise<Response> {
  const hasBody = !["GET", "HEAD"].includes(request.method);
  return fetch(request.url, {
    method: request.method,
    headers: [...request.headers],
    body: hasBody ? await request.arrayBuffer() : undefined,
    redirect: "manual",
  });
}

/** Stands in for Cloudflare's Turnstile siteverify and the test Access team's keys, so tests never call out. */
async function outboundFetch(request: Request): Promise<Response> {
  if (request.url === `https://${TEST_ACCESS_TEAM_DOMAIN}/cdn-cgi/access/certs`) {
    return Response.json(testAccessSigningKeys);
  }
  if (request.url !== TURNSTILE_SITEVERIFY_URL) return passedOn(request);
  const form = await request.formData();
  const success =
    form.get("secret") === "test-turnstile-secret" && form.get("response") === TURNSTILE_TOKEN_THAT_PASSES;
  return Response.json({ success });
}

// Tests run against the built Worker (`pnpm build` first), so they exercise
// the same server bundle and generated config that gets deployed.
export default defineConfig({
  plugins: [
    cloudflareTest(async ({ inject }) => ({
      wrangler: { configPath: "./build/server/wrangler.json" },
      remoteBindings: false,
      miniflare: {
        bindings: {
          CORE_DB_MIGRATIONS: await readD1Migrations(path.join(import.meta.dirname, "migrations/core")),
          PLACES_GB_DB_MIGRATIONS: await readD1Migrations(path.join(import.meta.dirname, "migrations/places-gb")),
          TURNSTILE_SECRET_KEY: "test-turnstile-secret",
          // Most tests change data and fetch pages again; test/page-cache.test.ts turns it on for itself.
          PAGE_CACHE: "off",
          ACCESS_TEAM_DOMAIN: TEST_ACCESS_TEAM_DOMAIN,
          ACCESS_AUD: "test-access-application",
          // A local .dev.vars may set it; the admin tests turn it on for themselves.
          ADMIN_DEV_EMAIL: "",
          TEST_ACCESS_SIGNING_KEY: JSON.stringify(testAccessKeyPair.privateKey.export({ format: "jwk" })),
          TEST_ACCESS_SIGNING_KEY_ID,
          // Sign-in against a fake auth service (test/fake-issuer-setup.ts).
          AUTH_ISSUER: inject("fakeIssuerUrl"),
          HIKING_CLIENT_SECRET: TEST_APP.clientSecret,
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
    globalSetup: ["test/fake-issuer-setup.ts"],
  },
});
