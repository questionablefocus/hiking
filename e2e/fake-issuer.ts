// A fake Questionable Focus sign-in for the end-to-end tests and local development: `node e2e/fake-issuer.ts`.
// Playwright starts it; .dev.vars.example points AUTH_ISSUER at it. It signs anyone in as anyone, so it only ever runs
// on this machine (the kit refuses any other host).
import { startFakeIssuer } from "@questionablefocus/auth-client/testing/node";

import {
  DEV_PORT,
  E2E_PORT,
  E2E_PORTS_SIGNED_IN_FROM,
  FAKE_ISSUER_PORT,
  FAKE_ISSUER_URL,
  LOCAL_CLIENT_SECRET,
} from "./support/fake-issuer-settings.ts";

function e2ePorts(): number[] {
  const { from, to } = E2E_PORTS_SIGNED_IN_FROM;
  return Array.from({ length: to - from + 1 }, (_, index) => from + index);
}

await startFakeIssuer({
  port: FAKE_ISSUER_PORT,
  apps: [
    {
      clientId: "hiking",
      clientSecret: LOCAL_CLIENT_SECRET,
      redirectUris: [...e2ePorts(), E2E_PORT, DEV_PORT].map((port) => `http://localhost:${port}/auth/callback`),
    },
  ],
});
console.log(`Fake sign-in running at ${FAKE_ISSUER_URL}`);
