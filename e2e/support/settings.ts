import { expect, type Page } from "@playwright/test";

/** Chooses kilometres or miles on the settings page, as someone would before going on to other pages. */
export async function chooseDistanceUnits(page: Page, units: "Kilometres" | "Miles") {
  await page.goto("/settings");
  const choice = page.getByRole("group", { name: "Distance units" });
  await choice.getByText(units, { exact: true }).click();
  await expect(choice.getByRole("radio", { name: units })).toBeChecked();
}
