import type { Page } from "@playwright/test";

/** One of the planner's folds, by its title: "Stretch and direction", "Places near each night" or "Download GPX or print". */
export type PlannerFold = "Stretch and direction" | "Places near each night" | "Download GPX or print";

/** Opens a fold of the planner, as someone would by tapping its title; one already open stays open. */
export async function openFold(page: Page, title: PlannerFold) {
  const fold = page.locator("details", { has: page.getByRole("heading", { name: title, exact: true }) });
  if (await fold.evaluate((details: HTMLDetailsElement) => details.open)) return;
  await fold.locator("summary").click();
}

/** A day of the planner's itinerary, by its number (rest days count). */
export function plannedDay(page: Page, dayNumber: number) {
  return page
    .getByRole("region", { name: "Itinerary" })
    .getByRole("listitem", { name: `Day ${dayNumber}`, exact: true });
}

/** Opens days of the planner's itinerary, as someone would by tapping each one; days already open stay open. */
export async function openDays(page: Page, ...dayNumbers: number[]) {
  for (const dayNumber of dayNumbers) {
    const day = plannedDay(page, dayNumber);
    // oxlint-disable-next-line no-await-in-loop -- one day after another, as someone taps them
    if (await day.locator("details").evaluate((details: HTMLDetailsElement) => details.open)) continue;
    // oxlint-disable-next-line no-await-in-loop -- one day after another, as someone taps them
    await day.locator("summary").click();
  }
}
