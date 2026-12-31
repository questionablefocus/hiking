import { defineConfig, devices } from "@playwright/test";

import { E2E_PORT as PORT, FAKE_ISSUER_URL } from "./e2e/support/fake-issuer-settings.ts";

const isCI = Boolean(process.env.CI);

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: isCI,
  retries: isCI ? 2 : 0,
  reporter: isCI ? [["github"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "retain-on-failure",
    // Layout assertions measure settled positions, so skip animations such as the bottom sheet resizing.
    reducedMotion: "reduce",
    launchOptions: {
      // Headless Chromium needs software WebGL to render the MapLibre map.
      args: ["--enable-unsafe-swiftshader", "--use-angle=swiftshader"],
    },
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "mobile", use: { ...devices["Pixel 7"] } },
    {
      // Safari on iPhone lays out, scrolls and handles taps differently, so the mobile layout and the maps of the home
      // page and route books are checked in WebKit too.
      name: "mobile-webkit",
      testMatch: ["mobile-layout.spec.ts", "book-map.spec.ts", "home-map.spec.ts", "long-trip.spec.ts"],
      use: { ...devices["iPhone 15"], launchOptions: {} },
    },
  ],
  webServer: [
    {
      // Stage .dev.vars.example directly into build/server/.dev.vars so E2E always gets Cloudflare's test Turnstile
      // keys, ADMIN_DEV_EMAIL=admin@localhost and the fake sign-in without touching or depending on a developer's
      // personal root .dev.vars.
      command: `pnpm db:migrate:local && pnpm db:seed:local && pnpm build && cp .dev.vars.example build/server/.dev.vars && pnpm exec vite preview --port ${PORT} --strictPort`,
      url: `http://localhost:${PORT}/api/health`,
      reuseExistingServer: !isCI,
      timeout: 120_000,
    },
    {
      command: "node e2e/fake-issuer.ts",
      url: `${FAKE_ISSUER_URL}/.well-known/jwks.json`,
      reuseExistingServer: !isCI,
    },
  ],
});
