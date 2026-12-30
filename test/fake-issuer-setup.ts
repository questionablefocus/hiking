import { startFakeIssuer } from "@questionablefocus/auth-client/testing/node";
import type { TestProject } from "vitest/node";

import { TEST_APP } from "./fake-issuer-app";

declare module "vitest" {
  export interface ProvidedContext {
    /** The fake auth service's origin, for vitest.config.ts to bind as AUTH_ISSUER. */
    fakeIssuerUrl: string;
  }
}

/** Starts a fake auth service in Node for the Worker tests, whose AUTH_ISSUER points at it (vitest.config.ts). */
export default async function startTheFakeIssuer(project: TestProject) {
  const fakeIssuer = await startFakeIssuer({ apps: [TEST_APP] });
  project.provide("fakeIssuerUrl", fakeIssuer.issuer);
  return () => fakeIssuer.close();
}
