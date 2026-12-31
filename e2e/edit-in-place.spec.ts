import { openPlannerSignedIn, signInAsNewAccount } from "./support/accounts.ts";
import { itinerary, saveCurrentPlan, setDays } from "./support/planner.ts";
import { expect, newTestContext, type Page, test } from "./support/test.ts";

/** Saves the trip the planner suggests for the South Downs Way, signed in as an account of its own, and gives its link. */
async function saveAPlan(page: Page): Promise<string> {
  await openPlannerSignedIn(page);
  return saveCurrentPlan(page);
}

test("a plan's owner edits it at its own link, and anyone with the link sees the change", async ({ page, browser }) => {
  const planPath = await saveAPlan(page);

  await page.getByRole("link", { name: "Edit plan" }).click();
  await expect(page).toHaveURL(new RegExp(`${planPath}/edit$`));
  await setDays(page, "9");
  await expect(page.getByRole("heading", { level: 2, name: "9-day trip on the South Downs Way" })).toBeVisible();
  await expect(page.getByText("All changes saved")).toBeVisible({ timeout: 10_000 });
  await page.getByRole("button", { name: "Done" }).click();

  await expect(page).toHaveURL(new RegExp(`${planPath}$`));
  await expect(page.getByRole("heading", { level: 2, name: "9-day trip on the South Downs Way" })).toBeVisible();

  const readerContext = await newTestContext(browser);
  const reader = await readerContext.newPage();
  await reader.goto(planPath);
  await expect(reader.getByRole("heading", { level: 2, name: "9-day trip on the South Downs Way" })).toBeVisible();
  await expect(reader.getByRole("link", { name: "Edit plan" })).toHaveCount(0);
  await readerContext.close();
});

test("changes made just before leaving the editor are kept", async ({ page }) => {
  const planPath = await saveAPlan(page);
  await page.goto(`${planPath}/edit`);
  await expect(itinerary(page)).toBeVisible({ timeout: 20_000 });

  await setDays(page, "10");
  await page.getByRole("button", { name: "Done" }).click();

  await expect(page).toHaveURL(new RegExp(`${planPath}$`));
  await expect(page.getByRole("heading", { level: 2, name: "10-day trip on the South Downs Way" })).toBeVisible();
});

test("saving a copy of someone else's plan opens the copy for editing, leaving theirs as it was", async ({
  page,
  browser,
}) => {
  const planPath = await saveAPlan(page);
  const visitorContext = await newTestContext(browser);
  const visitor = await visitorContext.newPage();
  await signInAsNewAccount(visitor);

  await visitor.goto(planPath);
  await visitor.getByRole("button", { name: "Save a copy to My plans" }).click();

  await expect(visitor).toHaveURL(/\/plans\/[A-Za-z0-9_-]{22}\/edit$/);
  expect(new URL(visitor.url()).pathname).not.toBe(`${planPath}/edit`);
  await setDays(visitor, "5");
  await expect(visitor.getByText("All changes saved")).toBeVisible({ timeout: 10_000 });
  await visitorContext.close();

  await page.reload();
  await expect(page.getByRole("heading", { level: 2, name: "7-day trip on the South Downs Way" })).toBeVisible();
});

test("going back from the editor straight after a change waits for it to be saved, so the plan shows it", async ({
  page,
}) => {
  const planPath = await saveAPlan(page);
  await page.getByRole("link", { name: "Edit plan" }).click();
  await expect(itinerary(page)).toBeVisible({ timeout: 20_000 });

  await setDays(page, "11");
  await page.goBack();

  await expect(page).toHaveURL(new RegExp(`${planPath}$`));
  await expect(page.getByRole("heading", { level: 2, name: "11-day trip on the South Downs Way" })).toBeVisible();
});
