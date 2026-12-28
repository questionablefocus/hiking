declare namespace Cloudflare {
  interface Env {
    /** Database migrations, read by vitest.config.ts and applied by the test setup. */
    CORE_DB_MIGRATIONS: import("cloudflare:test").D1Migration[];
    PLACES_GB_DB_MIGRATIONS: import("cloudflare:test").D1Migration[];
  }
}
