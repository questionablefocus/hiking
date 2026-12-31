import { randomBytes } from "node:crypto";

import { test as base, type Browser, type BrowserContext, expect } from "@playwright/test";

import { E2E_PORT } from "./fake-issuer-settings.ts";
import { stubOpenFreeMapBasemap } from "./map.ts";

const contextIps = new WeakMap<BrowserContext, string>();

/** A unique RFC 2544 benchmark IPv4 address per test context so parallel plan saves never share a rate-limit bucket. */
function uniqueTestIp(): string {
  const [a, b] = randomBytes(2);
  return `198.18.${a}.${(b % 254) + 1}`;
}

/** The per-context `CF-Connecting-IP` header value assigned to `context`, if configured via `e2e/support/test.ts`. */
export function testIpFor(context: BrowserContext): string | undefined {
  return contextIps.get(context);
}

/** Installs per-context rate-limit IP isolation and optional OpenFreeMap basemap stubbing on a BrowserContext. */
export async function configureTestContext(
  context: BrowserContext,
  { stubOpenFreeMap = true }: { stubOpenFreeMap?: boolean } = {},
) {
  const ip = uniqueTestIp();
  contextIps.set(context, ip);
  if (stubOpenFreeMap) await stubOpenFreeMapBasemap(context);
  await context.route(`http://localhost:${E2E_PORT}/**`, async (route) => {
    await route.fallback({
      headers: { ...route.request().headers(), "cf-connecting-ip": ip },
    });
  });
}

/** Creates an isolated extra BrowserContext (e.g. for a second user) with the same IP isolation and basemap stub. */
export async function newTestContext(browser: Browser, options?: Parameters<Browser["newContext"]>[0]) {
  const context = await browser.newContext(options);
  await configureTestContext(context);
  return context;
}

export const test = base.extend<{ stubOpenFreeMap: boolean }>({
  stubOpenFreeMap: [true, { option: true }],
  context: async ({ context, stubOpenFreeMap }, provide) => {
    await configureTestContext(context, { stubOpenFreeMap });
    await provide(context);
  },
});

export { expect };
export type { Browser, BrowserContext, Locator, Page } from "@playwright/test";
