import { expect, type Page, test } from "@playwright/test";

import { openPlannerSignedIn } from "./support/accounts.ts";

function itinerary(page: Page) {
  return page.getByRole("region", { name: "Itinerary" });
}

async function setDays(page: Page, days: string) {
  const field = page.getByRole("region", { name: "Trip settings" }).getByRole("spinbutton", { name: "Days" });
  await field.fill(days);
  await field.press("Enter");
  await expect(itinerary(page)).toContainText(`${days} days`);
}

test("an unsaved trip is kept when leaving the planner, and comes back with it, until started afresh", async ({
  page,
}) => {
  await openPlannerSignedIn(page);
  await setDays(page, "9");

  await page.getByRole("banner").getByRole("link", { name: "Route books" }).click();
  await expect(page).toHaveURL(/\/books$/);
  await page.goto("/routes/south-downs-way/plan");

  await expect(itinerary(page)).toContainText("9 days", { timeout: 20_000 });
  const unsaved = page.getByRole("region", { name: "Unsaved trip" });
  await expect(unsaved).toContainText("It isn't saved yet.");

  await unsaved.getByRole("button", { name: "Start afresh" }).click();

  await expect(itinerary(page)).toContainText("7 days");
  await expect(unsaved).toBeHidden();
  await page.reload();
  await expect(itinerary(page)).toContainText("7 days", { timeout: 20_000 });
  await expect(unsaved).toBeHidden();
});

test("a trip saved to a link of its own isn't kept as a draft any more", async ({ page }) => {
  await openPlannerSignedIn(page);
  await setDays(page, "8");
  await page.reload();
  await expect(page.getByRole("region", { name: "Unsaved trip" })).toBeVisible({ timeout: 20_000 });
  await expect(itinerary(page)).toContainText("8 days");

  await page.getByRole("button", { name: "Save and share this plan" }).click();
  await expect(page).toHaveURL(/\/plans\/[A-Za-z0-9_-]{22}$/, { timeout: 30_000 });
  await page.goto("/routes/south-downs-way/plan");

  await expect(itinerary(page)).toContainText("7 days", { timeout: 20_000 });
  await expect(page.getByRole("region", { name: "Unsaved trip" })).toBeHidden();
});
