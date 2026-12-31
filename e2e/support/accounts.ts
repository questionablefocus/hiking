import { expect, type Page, request } from "@playwright/test";

import { E2E_PORT } from "./fake-issuer-settings.ts";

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
 * Signs the page's browser in as an account of its own, made up for the test, so nothing one test's account keeps
 * (its remembered place types, its plans) reaches another test. Planning needs an account wherever signing in is on,
 * as it is in these tests. The sign-in runs outside the browser, as the Worker tests' does, and the browser is given
 * its cookies (WebKit as plain cookies: it keeps no `Secure` cookie for http://localhost, the tests' server).
 */
export async function signInAsNewAccount(page: Page): Promise<string> {
  const email = `e2e-${crypto.randomUUID()}@example.com`;
  const api = await request.newContext({ baseURL: `http://localhost:${E2E_PORT}` });
  const toSignIn = await api.get("/auth/sign-in", { maxRedirects: 0 });
  const authorizeUrl = new URL(toSignIn.headers()["location"] ?? "");
  authorizeUrl.searchParams.set("login_hint", email);
  const backToHiking = new URL((await api.get(authorizeUrl.href, { maxRedirects: 0 })).headers()["location"] ?? "");
  await api.get(`${backToHiking.pathname}${backToHiking.search}`, { maxRedirects: 0 });
  const { cookies } = await api.storageState();
  if (page.context().browser()?.browserType().name() === "webkit") {
    for (const cookie of cookies) cookie.secure = false;
  }
  await page.context().addCookies(cookies);
  await api.dispose();
  return email;
}
