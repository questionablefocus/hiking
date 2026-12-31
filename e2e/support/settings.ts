import { expect, type Page } from "@playwright/test";

const OTHER_UNITS = { Kilometres: "Miles", Miles: "Kilometres" } as const;
const STORED_UNITS = { Kilometres: "km", Miles: "mi" } as const;

/**
 * Chooses kilometres or miles on the settings page, already open. A tap before the page has hydrated checks the radio
 * button but changes nothing, so it taps the other choice and then this one until the choice is kept on the device
 * (where it's kept even when signed in, as well as with the account).
 */
export async function chooseDistanceUnitsHere(page: Page, units: "Kilometres" | "Miles") {
  const choice = page.getByRole("group", { name: "Distance units" });
  await expect(async () => {
    await choice.getByText(OTHER_UNITS[units], { exact: true }).click();
    await choice.getByText(units, { exact: true }).click();
    await expect
      .poll(() => page.evaluate(() => localStorage.getItem("hiking:distance-units")), { timeout: 1000 })
      .toBe(STORED_UNITS[units]);
  }).toPass();
  await expect(choice.getByRole("radio", { name: units })).toBeChecked();
}

/** Chooses kilometres or miles on the settings page, as someone would before going on to other pages. */
export async function chooseDistanceUnits(page: Page, units: "Kilometres" | "Miles") {
  await page.goto("/settings");
  await chooseDistanceUnitsHere(page, units);
}
