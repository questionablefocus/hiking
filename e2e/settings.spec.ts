import { expect, test } from "@playwright/test";

import { signInAs } from "./support/accounts.ts";
import { chooseDistanceUnitsHere } from "./support/settings.ts";

test("settings open from the header, and miles chosen there are used everywhere and remembered", async ({ page }) => {
  await page.goto("/routes/south-downs-way");
  const stats = page.getByRole("region", { name: "Route stats" });
  await expect(stats).toContainText("163.6 km");
  await expect(page.getByRole("group", { name: "Distance units" })).toHaveCount(0);

  await page.getByRole("banner").getByRole("link", { name: "Settings" }).click();
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
  await expect(page.getByText("Kept on this device.")).toBeVisible();
  const units = page.getByRole("group", { name: "Distance units" });
  await expect(units.getByRole("radio", { name: "Kilometres" })).toBeChecked();
  await chooseDistanceUnitsHere(page, "Miles");
  await page.getByRole("link", { name: "← Back" }).click();

  await expect(page).toHaveURL(/\/routes\/south-downs-way$/);
  await expect(stats).toContainText("101.6 mi");
  await expect(stats).toContainText("12,890 ft");
  await page.goto("/?q=south+downs");
  await expect(page.getByRole("list", { name: "Routes" })).toContainText("101.6 mi · 12,890 ft ascent");
  await expect(page.locator(".maplibregl-ctrl-scale")).toHaveText(/mi|ft/, { timeout: 20_000 });
});

test("the settings controls can be used with the keyboard", async ({ page }) => {
  await page.goto("/settings");
  const units = page.getByRole("group", { name: "Distance units" });

  // Arrow keys before the page has hydrated move the check but change nothing, so press until the choice is kept.
  await expect(async () => {
    await units.getByRole("radio", { name: "Kilometres" }).focus();
    await page.keyboard.press("ArrowRight");
    await expect
      .poll(() => page.evaluate(() => localStorage.getItem("hiking:distance-units")), { timeout: 1000 })
      .toBe("mi");
  }).toPass();

  await expect(units.getByRole("radio", { name: "Miles" })).toBeChecked();
});

test("a signed-in person's units are kept with their account and follow them to another device", async ({
  page,
}, testInfo) => {
  // Someone new for each browser and run, so tests running at once, or earlier runs, never change each other's choice.
  const email = `settings-${testInfo.project.name}-${Date.now()}@example.com`;
  await page.goto("/settings");
  await signInAs(page, email);
  await expect(page.getByText("Kept with your account, so they follow you to any device.")).toBeVisible();

  const saved = page.waitForResponse("**/api/preferences/settings");
  await chooseDistanceUnitsHere(page, "Miles");
  expect((await saved).status()).toBe(204);

  // Another device: nothing kept in the browser, signed out, then signed in again.
  await page.context().clearCookies();
  await page.evaluate(() => localStorage.clear());
  await page.goto("/routes/south-downs-way");
  const stats = page.getByRole("region", { name: "Route stats" });
  await expect(stats).toContainText("163.6 km");
  await signInAs(page, email);
  await expect(stats).toContainText("101.6 mi");
});
