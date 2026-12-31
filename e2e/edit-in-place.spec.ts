import { expect, type Page, test } from "@playwright/test";

import { signInAsNewAccount } from "./support/accounts.ts";

function itinerary(page: Page) {
  return page.getByRole("region", { name: "Itinerary" });
}

/** Saves the trip the planner suggests for the South Downs Way, signed in as an account of its own, and gives its link. */
async function saveAPlan(page: Page): Promise<string> {
  await signInAsNewAccount(page);
  await page.goto("/routes/south-downs-way/plan");
  await expect(itinerary(page)).toBeVisible({ timeout: 20_000 });
  await page.getByRole("button", { name: "Save and share this plan" }).click();
  await expect(page).toHaveURL(/\/plans\/[A-Za-z0-9_-]{22}$/, { timeout: 30_000 });
  return new URL(page.url()).pathname;
}

test("a plan's owner edits it at its own link, and anyone with the link sees the change", async ({ page, browser }) => {
  const planPath = await saveAPlan(page);

  await page.getByRole("link", { name: "Edit plan" }).click();
  await expect(page).toHaveURL(new RegExp(`${planPath}/edit$`));
  const days = page.getByRole("region", { name: "Trip settings" }).getByRole("spinbutton", { name: "Days" });
  await days.fill("9");
  await days.press("Enter");
  await expect(page.getByRole("heading", { level: 2, name: "9-day trip on the South Downs Way" })).toBeVisible();
  await expect(page.getByText("All changes saved")).toBeVisible({ timeout: 10_000 });
  await page.getByRole("button", { name: "Done" }).click();

  await expect(page).toHaveURL(new RegExp(`${planPath}$`));
  await expect(page.getByRole("heading", { level: 2, name: "9-day trip on the South Downs Way" })).toBeVisible();

  const reader = await (await browser.newContext()).newPage();
  await reader.goto(planPath);
  await expect(reader.getByRole("heading", { level: 2, name: "9-day trip on the South Downs Way" })).toBeVisible();
  await expect(reader.getByRole("link", { name: "Edit plan" })).toHaveCount(0);
});

test("changes made just before leaving the editor are kept", async ({ page }) => {
  const planPath = await saveAPlan(page);
  await page.goto(`${planPath}/edit`);
  await expect(itinerary(page)).toBeVisible({ timeout: 20_000 });

  const days = page.getByRole("region", { name: "Trip settings" }).getByRole("spinbutton", { name: "Days" });
  await days.fill("10");
  await days.press("Enter");
  await page.getByRole("button", { name: "Done" }).click();

  await expect(page).toHaveURL(new RegExp(`${planPath}$`));
  await expect(page.getByRole("heading", { level: 2, name: "10-day trip on the South Downs Way" })).toBeVisible();
});

test("saving a copy of someone else's plan opens the copy for editing, leaving theirs as it was", async ({
  page,
  browser,
}) => {
  const planPath = await saveAPlan(page);
  const visitor = await (await browser.newContext()).newPage();
  await signInAsNewAccount(visitor);

  await visitor.goto(planPath);
  await visitor.getByRole("button", { name: "Save a copy to My plans" }).click();

  await expect(visitor).toHaveURL(/\/plans\/[A-Za-z0-9_-]{22}\/edit$/);
  expect(new URL(visitor.url()).pathname).not.toBe(`${planPath}/edit`);
  const days = visitor.getByRole("region", { name: "Trip settings" }).getByRole("spinbutton", { name: "Days" });
  await days.fill("5");
  await days.press("Enter");
  await expect(visitor.getByText("All changes saved")).toBeVisible({ timeout: 10_000 });

  await page.reload();
  await expect(page.getByRole("heading", { level: 2, name: "7-day trip on the South Downs Way" })).toBeVisible();
});

test("going back from the editor straight after a change waits for it to be saved, so the plan shows it", async ({
  page,
}) => {
  const planPath = await saveAPlan(page);
  await page.getByRole("link", { name: "Edit plan" }).click();
  await expect(itinerary(page)).toBeVisible({ timeout: 20_000 });

  const days = page.getByRole("region", { name: "Trip settings" }).getByRole("spinbutton", { name: "Days" });
  await days.fill("11");
  await days.press("Enter");
  await page.goBack();

  await expect(page).toHaveURL(new RegExp(`${planPath}$`));
  await expect(page.getByRole("heading", { level: 2, name: "11-day trip on the South Downs Way" })).toBeVisible();
});
