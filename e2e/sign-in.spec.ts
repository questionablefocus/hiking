import { expect, type Page, test } from "./support/test.ts";

function accountMenu(page: Page) {
  return page.getByRole("banner").getByLabel("Account: Test Person");
}

test("signing in from a page comes back to it, signed in, and signing out leaves it signed out", async ({ page }) => {
  await page.goto("/books");
  await page.getByRole("banner").getByRole("link", { name: "Sign in" }).click();

  await expect(page).toHaveURL(/\/books$/);
  await expect(accountMenu(page)).toBeVisible();

  await accountMenu(page).click();
  await page.getByRole("button", { name: "Sign out", exact: true }).click();

  await expect(page).toHaveURL(/\/books$/);
  await expect(page.getByRole("banner").getByRole("link", { name: "Sign in" })).toBeVisible();
  await expect(accountMenu(page)).toBeHidden();
});

test("signing in comes back to the page's whole address, query and all", async ({ page }) => {
  await page.goto("/books?from=newsletter");
  const signIn = page.getByRole("banner").getByRole("link", { name: "Sign in" });
  // The server's HTML names the page by its path alone (it may be kept for everyone); the browser adds the query.
  await expect(signIn).toHaveAttribute("href", /return_to=%2Fbooks%3Ffrom%3Dnewsletter$/);

  await signIn.click();

  await expect(page).toHaveURL(/\/books\?from=newsletter$/);
  await expect(accountMenu(page)).toBeVisible();
});

test("signing out of all apps comes back to the home page, signed out", async ({ page }) => {
  await page.goto("/books");
  await page.getByRole("banner").getByRole("link", { name: "Sign in" }).click();
  await accountMenu(page).click();

  await page.getByRole("button", { name: "Sign out of all apps" }).click();

  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("banner").getByRole("link", { name: "Sign in" })).toBeVisible();
});

test("planning a trip asks someone signed out to sign in first, then opens the planner", async ({ page }) => {
  await page.goto("/routes/south-downs-way");
  await expect(page.getByRole("banner").getByRole("link", { name: "Sign in" })).toBeVisible();

  await page.getByRole("link", { name: "Plan a trip" }).click();

  // The fake sign-in signs its Test Person in at once, and comes back to the planner.
  await expect(page).toHaveURL(/\/routes\/south-downs-way\/plan$/);
  await expect(accountMenu(page)).toBeVisible();
  await expect(page.getByRole("region", { name: "Itinerary" })).toBeVisible({ timeout: 20_000 });
});
