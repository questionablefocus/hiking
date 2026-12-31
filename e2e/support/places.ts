import type { Page } from "@playwright/test";

/** The "Places along the route" section of a route page. */
export function placesSection(page: Page) {
  return page.getByRole("region", { name: "Places along the route" });
}

/**
 * Someone who has chosen these kinds of place (and, if given, how far from the route) on the settings page of this
 * device, before any page of the test opens. Kinds are `places.category` values ("hostel", "water" …).
 */
export async function haveChosenPlaces(page: Page, placeCategories: string[], placesRadiusM?: number) {
  const settings = JSON.stringify({ placeCategories, placesRadiusM });
  await page.addInitScript((chosen) => localStorage.setItem("hiking:settings", chosen), settings);
}
