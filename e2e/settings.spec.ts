import { expect, test } from "@playwright/test";

import { signInAs, signInAsNewAccount } from "./support/accounts.ts";
import { openFold } from "./support/planner.ts";
import {
  chooseDistanceUnits,
  chooseDistanceUnitsHere,
  haveChosenSettings,
  placesSettings,
  plannerSettings,
} from "./support/settings.ts";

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
  await placesSettings(page).getByRole("button", { name: "Campsites", exact: true }).click();
  await placesSettings(page).getByRole("button", { name: "Water", exact: true }).click();
  await page.getByRole("group", { name: "Within" }).getByText("5 km", { exact: true }).click();

  await page.goto("/routes/south-downs-way");
  const places = page.getByRole("region", { name: "Places along the route" });
  await expect(places).toContainText("Campsites, Water · within 5 km");
  await expect(places.getByRole("list", { name: "Places along the route" })).toBeVisible({ timeout: 20_000 });
  await page.goto("/routes/west-highland-way");
  await expect(places).toContainText("Campsites, Water · within 5 km");

  await places.getByRole("link", { name: "Change the places shown" }).click();
  await expect(placesSettings(page).getByRole("button", { name: "Campsites", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});

test("the planner starts with the places chosen for nights that its route can have, not those along routes", async ({
  page,
}) => {
  const placesRequests: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/places?")) placesRequests.push(new URL(request.url()).searchParams.get("categories")!);
  });
  await haveChosenSettings(page, {
    placeCategories: ["hotel"],
    placesRadiusM: 5000,
    nightPlaceCategories: ["campsite", "shelter"],
  });
  await signInAsNewAccount(page);

  await page.goto("/routes/south-downs-way/plan");

  const tripSettings = page.getByRole("region", { name: "Trip settings" });
  await expect(tripSettings).toContainText("Campsites · within 5 km", { timeout: 20_000 });
  await openFold(page, "Places near each night");
  await expect(tripSettings.getByRole("button", { name: "Campsites", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
    { timeout: 20_000 },
  );
  await expect(tripSettings.getByRole("button", { name: "Hotels", exact: true })).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await expect(tripSettings.getByRole("radio", { name: "5 km" })).toBeChecked();
  await page.getByRole("region", { name: "Itinerary" }).getByText("Night 1", { exact: true }).scrollIntoViewIfNeeded();
  await expect.poll(() => placesRequests.length, { timeout: 20_000 }).toBeGreaterThan(0);
  expect(new Set(placesRequests)).toEqual(new Set(["campsite"]));
});

test("a new plan is split at the usual distance a day chosen in settings, or into the route's recommended days", async ({
  page,
}) => {
  await signInAsNewAccount(page);
  await page.goto("/settings");
  const planner = plannerSettings(page);
  await expect(planner.getByRole("radio", { name: "The route's recommended days" })).toBeChecked();

  await planner.getByRole("radio", { name: "My usual distance a day" }).check();
  const usualDistance = planner.getByRole("spinbutton", { name: "Usual distance a day (km)" });
  await expect(usualDistance).toHaveValue("20");
  const savedUsualDistance = page.waitForResponse("**/api/preferences/settings");
  await usualDistance.fill("30");
  await usualDistance.press("Enter");
  await savedUsualDistance;
  await page.goto("/routes/south-downs-way/plan");

  const days = page.getByRole("region", { name: "Trip settings" }).getByRole("spinbutton", { name: "Days" });
  await expect(days).toHaveValue("6", { timeout: 20_000 });

  await page.goto("/settings");
  const savedRecommended = page.waitForResponse("**/api/preferences/settings");
  await planner.getByRole("radio", { name: "The route's recommended days" }).check();
  await savedRecommended;
  await page.goto("/routes/south-downs-way/plan");
  await expect(days).toHaveValue("7", { timeout: 20_000 });
});

test("new plans keep to the route's recommended days once chosen, even where another device had a usual distance", async ({
  page,
}) => {
  const anotherDevice = { newPlanDays: "usualDistance", usualDayDistanceM: 30000 };
  await haveChosenSettings(page, anotherDevice);
  // Signing in takes the device's choice to the account.
  const keptWithAccount = page.waitForResponse("**/api/preferences/settings");
  await signInAsNewAccount(page);
  await page.goto("/settings");
  await keptWithAccount;

  const savedRecommended = page.waitForResponse("**/api/preferences/settings");
  await plannerSettings(page).getByRole("radio", { name: "The route's recommended days" }).check();
  await savedRecommended;
  // This device now holds what another device of the same person would: the usual distance (set on every load).
  await page.goto("/routes/south-downs-way/plan");

  const days = page.getByRole("region", { name: "Trip settings" }).getByRole("spinbutton", { name: "Days" });
  await expect(days).toHaveValue("7", { timeout: 20_000 });
});

test("route page sections switched off in settings are gone from every route page, and come back when switched on", async ({
  page,
}) => {
  await page.goto("/settings");
  const sections = page.getByRole("region", { name: "Route pages show" });
  const terrain = sections.getByRole("switch", { name: "Difficulty and surface" });
  await expect(terrain).toBeChecked();
  await sections.getByText("Difficulty and surface").click();
  await expect(terrain).not.toBeChecked();
  await sections.getByRole("switch", { name: "Links and data" }).focus();
  await page.keyboard.press("Space");
  await expect(sections.getByRole("switch", { name: "Links and data" })).not.toBeChecked();

  await page.goto("/routes/west-highland-way");
  const summaries = page.locator("summary");
  await expect(summaries.filter({ hasText: /^Stages/ })).toBeVisible();
  await expect(summaries.filter({ hasText: /^Difficulty and surface/ })).toBeHidden();
  await expect(summaries.filter({ hasText: /^Links and data/ })).toBeHidden();

  await page.getByRole("banner").getByRole("link", { name: "Settings" }).click();
  await sections.getByText("Difficulty and surface").click();
  await expect(terrain).toBeChecked();
  await page.getByRole("link", { name: "← Back" }).click();
  await expect(summaries.filter({ hasText: /^Difficulty and surface/ })).toBeVisible();
});

test("sections hidden on this device are hidden before the page is drawn, not after it loads", async ({ page }) => {
  await haveChosenSettings(page, { hiddenRouteSections: ["elevationProfile", "stages"] });
  // Nothing from the app's JavaScript: the head script alone must hide them.
  await page.route("**/assets/**/*.js", (route) => route.abort());

  await page.goto("/routes/west-highland-way");

  await expect(page.getByRole("region", { name: "Elevation profile" })).toBeHidden();
  await expect(page.locator("summary").filter({ hasText: /^Stages/ })).toBeHidden();
  await expect(page.locator("summary").filter({ hasText: /^More about the route/ })).toBeVisible();
});

test("switching off a route page's places means none: not listed, not looked up and not on the map", async ({
  page,
}) => {
  const placesRequests: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/places?")) placesRequests.push(request.url());
  });
  await haveChosenSettings(page, { placeCategories: ["campsite"], hiddenRouteSections: ["places"] });

  await page.goto("/routes/south-downs-way");

  await expect(page.getByTestId("map")).toHaveAttribute("data-route-lines", "1", { timeout: 20_000 });
  await expect(page.getByRole("region", { name: "Places along the route" })).toBeHidden();
  await expect(page.getByTestId("map")).toHaveAttribute("data-places", "0");
  expect(placesRequests).toEqual([]);
});

test("a signed-in person's account wins over what this device hid", async ({ page }) => {
  // This device keeps the stages hidden on every load, as another device of theirs might.
  await haveChosenSettings(page, { hiddenRouteSections: ["stages"] });
  const keptWithAccount = page.waitForResponse("**/api/preferences/settings");
  await signInAsNewAccount(page);
  await page.goto("/settings");
  await keptWithAccount;

  const savedShown = page.waitForResponse("**/api/preferences/settings");
  await page.getByRole("region", { name: "Route pages show" }).getByText("Stages").click();
  await savedShown;
  await page.goto("/routes/west-highland-way");

  await expect(page.locator("summary").filter({ hasText: /^Stages/ })).toBeVisible();
});
