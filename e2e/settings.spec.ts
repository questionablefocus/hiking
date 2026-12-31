import { expect, test } from "@playwright/test";

import { signInAs, signInAsNewAccount } from "./support/accounts.ts";
import { haveChosenPlaces } from "./support/places.ts";
import { chooseDistanceUnits, chooseDistanceUnitsHere } from "./support/settings.ts";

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
  const kilometres = units.getByRole("radio", { name: "Kilometres" });
  await expect(kilometres).toBeEnabled();

  await kilometres.focus();
  await page.keyboard.press("ArrowRight");

  await expect(units.getByRole("radio", { name: "Miles" })).toBeChecked();
  await page.goto("/routes/south-downs-way");
  await expect(page.getByRole("region", { name: "Route stats" })).toContainText("101.6 mi");
});

test("miles chosen with the header's old switch, before the settings page, are still used", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("hiking:distance-units", "mi"));

  await page.goto("/routes/south-downs-way");

  await expect(page.getByRole("region", { name: "Route stats" })).toContainText("101.6 mi");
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

test("what a device had chosen goes with the account when someone signs in, and follows them", async ({
  page,
}, testInfo) => {
  const email = `settings-device-${testInfo.project.name}-${Date.now()}@example.com`;
  await chooseDistanceUnits(page, "Miles");
  await page.goto("/routes/south-downs-way");
  const saved = page.waitForResponse("**/api/preferences/settings");
  await signInAs(page, email);
  expect((await saved).status()).toBe(204);

  await page.context().clearCookies();
  await page.evaluate(() => localStorage.clear());
  await page.goto("/routes/south-downs-way");
  const stats = page.getByRole("region", { name: "Route stats" });
  await expect(stats).toContainText("163.6 km");
  await signInAs(page, email);
  await expect(stats).toContainText("101.6 mi");
});

test("places chosen in settings are shown along every route, with a link back to change them", async ({ page }) => {
  await page.goto("/settings");
  await page.getByRole("button", { name: "Campsites", exact: true }).click();
  await page.getByRole("button", { name: "Water", exact: true }).click();
  await page.getByRole("group", { name: "Within" }).getByText("5 km", { exact: true }).click();

  await page.goto("/routes/south-downs-way");
  const places = page.getByRole("region", { name: "Places along the route" });
  await expect(places).toContainText("Campsites, Water · within 5 km");
  await expect(places.getByRole("list", { name: "Places along the route" })).toBeVisible({ timeout: 20_000 });
  await page.goto("/routes/west-highland-way");
  await expect(places).toContainText("Campsites, Water · within 5 km");

  await places.getByRole("link", { name: "Change the places shown" }).click();
  await expect(page.getByRole("button", { name: "Campsites", exact: true })).toHaveAttribute("aria-pressed", "true");
});

test("the planner starts with the places chosen in settings that its route can have", async ({ page }) => {
  const placesRequests: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/places?")) placesRequests.push(new URL(request.url()).searchParams.get("categories")!);
  });
  await haveChosenPlaces(page, ["campsite", "shelter"], 5000);
  await signInAsNewAccount(page);

  await page.goto("/routes/south-downs-way/plan");

  const tripSettings = page.getByRole("region", { name: "Trip settings" });
  await expect(tripSettings.getByRole("button", { name: "Campsites", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
    { timeout: 20_000 },
  );
  await expect(tripSettings.getByRole("radio", { name: "5 km" })).toBeChecked();
  await page.getByRole("region", { name: "Itinerary" }).getByText("Night 1", { exact: true }).scrollIntoViewIfNeeded();
  await expect.poll(() => placesRequests.length, { timeout: 20_000 }).toBeGreaterThan(0);
  expect(new Set(placesRequests)).toEqual(new Set(["campsite"]));
});
