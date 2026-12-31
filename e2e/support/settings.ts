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
