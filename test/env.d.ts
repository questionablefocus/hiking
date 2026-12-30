declare namespace Cloudflare {
  interface Env {
    /** Database migrations, read by vitest.config.ts and applied by the test setup. */
    CORE_DB_MIGRATIONS: import("cloudflare:test").D1Migration[];
    PLACES_GB_DB_MIGRATIONS: import("cloudflare:test").D1Migration[];
    /** The private half of the stand-in Access team's signing key (a JWK, as JSON), and its key ID, from vitest.config.ts. */
    TEST_ACCESS_SIGNING_KEY: string;
    TEST_ACCESS_SIGNING_KEY_ID: string;
  }
}
