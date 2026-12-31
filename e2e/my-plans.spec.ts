import { expect, type Page, test } from "@playwright/test";

import { signInNextAs } from "./support/accounts.ts";

const PLANNER = "/routes/south-downs-way/plan";

function accountMenu(page: Page, name = "Test Person") {
  return page.getByRole("banner").getByLabel(`Account: ${name}`);
}

/** Opens the planner, which signs in the fake sign-in's Test Person on the way, and saves the trip it suggests. */
async function saveAPlan(page: Page): Promise<string> {
  await page.goto(PLANNER);
  await expect(page.getByRole("region", { name: "Itinerary" })).toBeVisible({ timeout: 20_000 });
  await page.getByRole("button", { name: "Save and share this plan" }).click();
  await expect(page).toHaveURL(/\/plans\/[A-Za-z0-9_-]{22}$/, { timeout: 30_000 });
  return new URL(page.url()).pathname;
}

test("a plan saved while signed in is found in My plans, and its owner can delete it", async ({ page }) => {
  await page.goto(PLANNER);
  await expect(accountMenu(page)).toBeVisible();
  await expect(page.getByRole("region", { name: "Save and share" })).toContainText(
    "It's kept in My plans, and you can keep changing it at the same link.",
  );

  const planPath = await saveAPlan(page);
  await expect(page.getByText("In My plans")).toBeVisible();

  await accountMenu(page).click();
  await page.getByRole("banner").getByRole("link", { name: "My plans" }).click();

  const myPlans = page.getByRole("list", { name: "My plans" });
  // Other tests sign in as the same Test Person, so the list may hold their plans too.
  const savedPlan = myPlans.locator(`a[href="${planPath}"]`);
  await expect(savedPlan).toContainText("7-day trip on the South Downs Way");

  await savedPlan.click();
  await page.getByText("Delete this plan").click();
  await page.getByLabel("Yes, delete it. Its link will stop working for everyone.").check();
  await page.getByRole("button", { name: "Delete plan" }).click();

  await expect(page).toHaveURL(/\/my-plans$/);
  await expect(page.locator(`a[href="${planPath}"]`)).toHaveCount(0);
  await page.goto(planPath);
  await expect(page.getByRole("heading", { name: "This plan was deleted, or doesn't exist" })).toBeVisible();
});

test("someone signed out can read a shared plan, and signs in to save a copy of it", async ({ page, browser }) => {
  const planPath = await saveAPlan(page);
  const visitor = await (await browser.newContext()).newPage();

  await visitor.goto(planPath);
  await expect(visitor.getByRole("heading", { level: 2, name: "7-day trip on the South Downs Way" })).toBeVisible();
  await signInNextAs(visitor, "visitor@example.com");
  await visitor.getByRole("link", { name: "Sign in to save a copy" }).click();

  await expect(visitor).toHaveURL(new RegExp(`${planPath}$`));
  await expect(accountMenu(visitor, "visitor@example.com")).toBeVisible();
  await visitor.getByRole("button", { name: "Save a copy to My plans" }).click();

  // The copy, at a link of its own, opens for editing.
  await expect(visitor).toHaveURL(/\/plans\/[A-Za-z0-9_-]{22}\/edit$/);
  expect(new URL(visitor.url()).pathname).not.toBe(`${planPath}/edit`);
});
