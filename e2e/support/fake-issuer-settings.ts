/**
 * The fake Questionable Focus sign-in that local runs and the end-to-end tests sign in with (e2e/fake-issuer.ts).
 * .dev.vars.example repeats the port and secret, as AUTH_ISSUER and LOCAL_HIKING_CLIENT_SECRET.
 */
export const FAKE_ISSUER_PORT = 4181;
export const FAKE_ISSUER_URL = `http://localhost:${FAKE_ISSUER_PORT}`;
export const LOCAL_CLIENT_SECRET = "hiking-secret-for-local-runs-only-0123456789";
/**
 * The end-to-end tests' server (playwright.config.ts). E2E_PORT lets two checkouts run their tests at once: with the
 * default, a second run would reuse the first's server.
 */
export const E2E_PORT = Number(process.env.E2E_PORT ?? 4173);
/**
 * The ports the fake sign-in accepts hiking's callback on: a range, so checkouts running their tests at once (each
 * with its own E2E_PORT) can share the one fake sign-in, which the second run reuses.
 */
export const E2E_PORTS_SIGNED_IN_FROM = { from: 4100, to: 4999 };
/** `pnpm dev`'s server. */
export const DEV_PORT = 5173;
