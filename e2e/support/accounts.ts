import { type APIResponse, type Cookie, expect, type Page, request } from "@playwright/test";

import { E2E_PORT } from "./fake-issuer-settings.ts";
import { openPlanner } from "./planner.ts";
import { testIpFor } from "./test.ts";

/**
 * Makes the page's next sign-in, however it starts, sign in as `email`, by adding the fake sign-in's `login_hint` to
 * hiking's redirect to it (the auth guide's recipe: Playwright only routes the first URL of a redirect chain).
 * Without it, the fake sign-in signs in its own Test Person.
 */
export async function signInNextAs(page: Page, email: string) {
  await page.route(`http://localhost:${E2E_PORT}/auth/sign-in*`, async (route) => {
    const response = await route.fetch({ maxRedirects: 0 });
    const location = new URL(response.headers()["location"] ?? "");
    location.searchParams.set("login_hint", email);
    await route.fulfill({ response, headers: { ...response.headers(), location: location.href } });
  });
}

/** Signs in from the current page's header as `email`. */
export async function signInAs(page: Page, email: string) {
  await signInNextAs(page, email);
  await page.getByRole("banner").getByRole("link", { name: "Sign in" }).click();
  await expect(page.getByRole("banner").getByLabel(`Account: ${email}`)).toBeVisible();
}

/**
 * Gives the page's browser a signed-in session's cookies. Chromium keeps them for http://localhost, the tests' server.
 * WebKit keeps no `Secure` cookie there, and drops a `Cookie` header set on a request it sends, so its requests to
 * hiking are sent by Playwright instead, carrying the session's cookies.
 */
async function giveTheBrowserTheSession(page: Page, cookies: Cookie[]) {
  const context = page.context();
  if (context.browser()?.browserType().name() !== "webkit") {
    await context.addCookies(cookies);
    return;
  }
  const cookieHeader = cookies.map(({ name, value }) => `${name}=${value}`).join("; ");
  const testIp = testIpFor(context);
  await context.route(`http://localhost:${E2E_PORT}/**`, async (route) => {
    const headers = {
      ...route.request().headers(),
      cookie: cookieHeader,
      ...(testIp ? { "cf-connecting-ip": testIp } : {}),
    };
    try {
      await route.fulfill({ response: await route.fetch({ headers, maxRedirects: 0 }) });
    } catch {
      // The page closed (the test ended) while its request was on the way: there's no one left to answer.
      await route.abort().catch(() => {});
    }
  });
}

/** Where a response redirects to, or a clear failure if it doesn't (sign-in is off, or the fake sign-in isn't up). */
function redirectOf(response: APIResponse): URL {
  const location = response.headers()["location"];
  if (!location) {
    throw new Error(
      `Signing in failed (${response.status()} from ${response.url()}): copy AUTH_ISSUER and HIKING_CLIENT_SECRET ` +
        "from .dev.vars.example into .dev.vars, and run `node e2e/fake-issuer.ts` (Playwright starts it)",
    );
  }
  return new URL(location, response.url());
}

/**
 * Signs the page's browser in as an account of its own, made up for the test, so nothing one test's account keeps
 * (its remembered place types, its plans) reaches another test. Planning needs an account wherever signing in is on,
 * as it is in these tests. The sign-in runs outside the browser, as the Worker tests' does.
 */
export async function signInAsNewAccount(page: Page): Promise<string> {
  const email = `e2e-${crypto.randomUUID()}@example.com`;
  const testIp = testIpFor(page.context());
  const api = await request.newContext({
    baseURL: `http://localhost:${E2E_PORT}`,
    extraHTTPHeaders: testIp ? { "cf-connecting-ip": testIp } : undefined,
  });
  const authorizeUrl = redirectOf(await api.get("/auth/sign-in", { maxRedirects: 0 }));
  authorizeUrl.searchParams.set("login_hint", email);
  const backToHiking = redirectOf(await api.get(authorizeUrl.href, { maxRedirects: 0 }));
  redirectOf(await api.get(`${backToHiking.pathname}${backToHiking.search}`, { maxRedirects: 0 }));
  await giveTheBrowserTheSession(page, (await api.storageState()).cookies);
  await api.dispose();
  return email;
}

/** Opens the South Downs Way's planner, signed in as an account of its own, as planning needs. */
export async function openPlannerSignedIn(page: Page) {
  await signInAsNewAccount(page);
  await openPlanner(page);
}
