import { expect, type Page } from "@playwright/test";

import { E2E_PORT } from "./fake-issuer-settings.ts";

/**
 * Signs in from the current page as `email`, by adding the fake sign-in's `login_hint` to hiking's redirect to it
 * (the auth guide's recipe: Playwright only routes the first URL of a redirect chain).
 */
export async function signInAs(page: Page, email: string) {
  await page.route(`http://localhost:${E2E_PORT}/auth/sign-in*`, async (route) => {
    const response = await route.fetch({ maxRedirects: 0 });
    const location = new URL(response.headers()["location"] ?? "");
    location.searchParams.set("login_hint", email);
    await route.fulfill({ response, headers: { ...response.headers(), location: location.href } });
  });
  await page.getByRole("banner").getByRole("link", { name: "Sign in" }).click();
  await expect(page.getByRole("banner").getByLabel(`Account: ${email}`)).toBeVisible();
}
