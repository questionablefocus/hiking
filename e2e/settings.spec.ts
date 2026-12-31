import { expect, test } from "@playwright/test";

import { signInAs } from "./support/accounts.ts";

test("settings open from the header, and miles chosen there are used everywhere and remembered", async ({ page }) => {
  await page.goto("/?q=south+downs");
  const routes = page.getByRole("list", { name: "Routes" });
  await expect(routes).toContainText("163.6 km");
  await expect(page.getByRole("group", { name: "Distance units" })).toHaveCount(0);

  await page.getByRole("banner").getByRole("link", { name: "Settings" }).click();
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
  await expect(page.getByText("Kept on this device.")).toBeVisible();
  const units = page.getByRole("group", { name: "Distance units" });
  await expect(units.getByRole("radio", { name: "Kilometres" })).toBeChecked();
  await units.getByText("Miles", { exact: true }).click();
  await page.getByRole("link", { name: "← Back" }).click();

  await expect(page).toHaveURL(/\?q=south\+downs$/);
  await expect(routes).toContainText("101.6 mi · 12,890 ft ascent");
  await page.reload();
  await expect(routes).toContainText("101.6 mi");
  await expect(page.locator(".maplibregl-ctrl-scale")).toHaveText(/mi|ft/, { timeout: 20_000 });
});

test("the settings controls can be used with the keyboard", async ({ page }) => {
  await page.goto("/settings");
  const units = page.getByRole("group", { name: "Distance units" });

  await units.getByRole("radio", { name: "Kilometres" }).focus();
  await page.keyboard.press("ArrowRight");

  await expect(units.getByRole("radio", { name: "Miles" })).toBeChecked();
});

test("a signed-in person's units are kept with their account and follow them to another browser", async ({
  page,
  browser,
}, testInfo) => {
  // Someone new for each browser and run, so tests running at once, or earlier runs, never change each other's choice.
  const email = `settings-${testInfo.project.name}-${Date.now()}@example.com`;
  await page.goto("/settings");
  await signInAs(page, email);
  await expect(page.getByText("Kept with your account, so they follow you to any device.")).toBeVisible();

  const saved = page.waitForResponse("**/api/preferences/settings");
  await page.getByRole("group", { name: "Distance units" }).getByText("Miles", { exact: true }).click();
  expect((await saved).status()).toBe(204);

  const elsewhere = await browser.newPage();
  await elsewhere.goto("/routes/south-downs-way");
  await expect(elsewhere.getByRole("region", { name: "Route stats" })).toContainText("163.6 km");
  await signInAs(elsewhere, email);
  await expect(elsewhere.getByRole("region", { name: "Route stats" })).toContainText("101.6 mi");
  await elsewhere.close();
});
