import { expect, type Page, test } from "@playwright/test";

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

test("signing out of all apps comes back to the home page, signed out", async ({ page }) => {
  await page.goto("/books");
  await page.getByRole("banner").getByRole("link", { name: "Sign in" }).click();
  await accountMenu(page).click();

  await page.getByRole("button", { name: "Sign out of all apps" }).click();

  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("banner").getByRole("link", { name: "Sign in" })).toBeVisible();
});
