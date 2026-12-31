import { openPlannerSignedIn } from "./support/accounts.ts";
import { itinerary, openPlanner, saveCurrentPlan, setDays } from "./support/planner.ts";
import { expect, type Page, test } from "./support/test.ts";

async function setDaysAndExpect(page: Page, days: string) {
  await setDays(page, days);
  await expect(itinerary(page)).toContainText(`${days} days`);
}

test("an unsaved trip is kept when leaving the planner, and comes back with it, until started afresh", async ({
  page,
}) => {
  await openPlannerSignedIn(page);
  await setDaysAndExpect(page, "9");

  await page.getByRole("banner").getByRole("link", { name: "Route books" }).click();
  await expect(page).toHaveURL(/\/books$/);
  await openPlanner(page);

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
  await setDaysAndExpect(page, "8");
  await page.reload();
  await expect(page.getByRole("region", { name: "Unsaved trip" })).toBeVisible({ timeout: 20_000 });
  await expect(itinerary(page)).toContainText("8 days");

  await saveCurrentPlan(page);
  await openPlanner(page);

  await expect(itinerary(page)).toContainText("7 days", { timeout: 20_000 });
  await expect(page.getByRole("region", { name: "Unsaved trip" })).toBeHidden();
});
