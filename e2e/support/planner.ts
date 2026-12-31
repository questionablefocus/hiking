import type { Locator, Page } from "@playwright/test";

/** A fold of a plan's pages, by its title. */
export type PlanFold =
  | "Stretch and direction"
  | "Places near each night"
  | "Download GPX or print"
  | "Invite people to edit"
  | "Delete this plan"
  | "Leave this plan";

/** Opens a fold of the planner or a saved plan's page, as someone would by tapping its title; one already open stays open. */
export async function openFold(page: Page, title: PlanFold) {
  const fold = page.locator("details", { has: page.getByRole("heading", { name: title, exact: true }) });
  if (await fold.evaluate((details: HTMLDetailsElement) => details.open)) return;
  await fold.locator("summary").click();
}

/** A day of the planner's itinerary, by its number (rest days count). */
export function plannedDay(page: Page, dayNumber: number) {
  return page
    .getByRole("region", { name: "Itinerary" })
    .getByRole("listitem", { name: `Day ${dayNumber}`, exact: true, includeHidden: true });
}

/** Opens a fold (a day, or a block of days) if it's closed, as someone would by tapping its title. */
async function openIfClosed(fold: Locator) {
  const details = fold.locator(":scope > details");
  if (await details.evaluate((element: HTMLDetailsElement) => element.open)) return;
  await details.locator(":scope > summary").click();
}

/**
 * Opens days of the planner's itinerary, as someone would by tapping each one (and, on a long trip, the block of ten
 * days it's in first); days already open stay open.
 */
export async function openDays(page: Page, ...dayNumbers: number[]) {
  const itinerary = page.getByRole("region", { name: "Itinerary" });
  for (const dayNumber of dayNumbers) {
    const day = plannedDay(page, dayNumber);
    const dayInBlock = page.getByRole("listitem", { name: `Day ${dayNumber}`, exact: true, includeHidden: true });
    const block = itinerary.locator('li[aria-label^="Days "]', { has: dayInBlock });
    // oxlint-disable-next-line no-await-in-loop -- one day after another, as someone taps them
    if ((await block.count()) > 0) await openIfClosed(block);
    // oxlint-disable-next-line no-await-in-loop -- one day after another, as someone taps them
    await openIfClosed(day);
  }
}
