import { expect, type Page } from "@playwright/test";

/**
 * Chooses kilometres or miles on the settings page, already open. The choices are disabled until the page has
 * hydrated, and a click waits for them.
 */
export async function chooseDistanceUnitsHere(page: Page, units: "Kilometres" | "Miles") {
  const choice = page.getByRole("group", { name: "Distance units" });
  await choice.getByText(units, { exact: true }).click();
  await expect(choice.getByRole("radio", { name: units })).toBeChecked();
}

/** Chooses kilometres or miles on the settings page, as someone would before going on to other pages. */
export async function chooseDistanceUnits(page: Page, units: "Kilometres" | "Miles") {
  await page.goto("/settings");
  await chooseDistanceUnitsHere(page, units);
}

/**
 * Someone who has chosen these settings on the settings page of this device, before any page of the test opens:
 * `{ placeCategories: ["hostel"], newPlanDays: "usualDistance" }` and so on, as /settings keeps them.
 */
export async function haveChosenSettings(page: Page, settings: Record<string, unknown>) {
  await page.addInitScript((chosen) => localStorage.setItem("hiking:settings", chosen), JSON.stringify(settings));
}

/** The "Places along routes" part of the settings page. */
export function placesSettings(page: Page) {
  return page.getByRole("region", { name: "Places along routes" });
}

/** The "Planning a trip" part of the settings page. */
export function plannerSettings(page: Page) {
  return page.getByRole("region", { name: "Planning a trip" });
}
