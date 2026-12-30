import { expect, type Page, test } from "@playwright/test";

async function signInFrom(page: Page, path: string) {
  await page.goto(path);
  await page.getByRole("banner").getByRole("link", { name: "Sign in" }).click();
  await expect(page.getByRole("banner").getByLabel("Account: Test Person")).toBeVisible();
}

test("a plan saved while signed in is found in My plans, and its owner can delete it", async ({ page }) => {
  await signInFrom(page, "/routes/south-downs-way/plan");
  await expect(page.getByRole("region", { name: "Itinerary" })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole("region", { name: "Save and share" })).toContainText("It's kept in My plans.");

  await page.getByRole("button", { name: "Save and share this plan" }).click();
  await expect(page).toHaveURL(/\/plans\/[A-Za-z0-9_-]{22}$/, { timeout: 30_000 });
  const planPath = new URL(page.url()).pathname;
  await expect(page.getByText("In My plans")).toBeVisible();

  await page.getByRole("banner").getByLabel("Account: Test Person").click();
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
