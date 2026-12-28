declare namespace Cloudflare {
  interface Env {
    /** Core database migrations, read by vitest.config.ts and applied by the test setup. */
    CORE_DB_MIGRATIONS: import("cloudflare:test").D1Migration[];
  }
}
