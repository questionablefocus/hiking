import { expect, type Locator, type Page } from "@playwright/test";

/** A fold of a plan's pages, by its title. */
export type PlanFold =
  | "Stretch and direction"
  | "Places near each night"
  | "Download GPX or print"
  | "Invite people to edit"
  | "Delete this plan"
  | "Leave this plan";

export function itinerary(page: Page) {
  return page.getByRole("region", { name: "Itinerary" });
}

export function settings(page: Page) {
  return page.getByRole("region", { name: "Trip settings" });
}

/** A day of the planner's itinerary, by its number (rest days count). */
export function day(page: Page, dayNumber: number) {
  return itinerary(page).getByRole("listitem", { name: `Day ${dayNumber}`, exact: true, includeHidden: true });
}

/** Opens the planner for a route (South Downs Way by default) and waits for its itinerary to appear. */
export async function openPlanner(page: Page, slug = "south-downs-way") {
  await page.goto(`/routes/${slug}/plan`);
  await expect(itinerary(page)).toBeVisible({ timeout: 20_000 });
}

/** Types a number of walking days and presses Enter, which is when the trip is re-split. */
export async function setDays(page: Page, days: string) {
  const field = settings(page).getByRole("spinbutton", { name: "Days" });
  await field.fill(days);
  await field.press("Enter");
}

/** Saves the current trip from the planner footer and returns the saved plan's `/plans/<id>` path. */
export async function saveCurrentPlan(page: Page): Promise<string> {
  await page.getByRole("button", { name: "Save and share this plan" }).click();
  await expect(page).toHaveURL(/\/plans\/[A-Za-z0-9_-]{22}$/, { timeout: 30_000 });
  return new URL(page.url()).pathname;
}

/** Opens a fold of the planner or a saved plan's page, as someone would by tapping its title; one already open stays open. */
export async function openFold(page: Page, title: PlanFold) {
  const fold = page.locator("details", { has: page.getByRole("heading", { name: title, exact: true }) });
  if (await fold.evaluate((details: HTMLDetailsElement) => details.open)) return;
  await fold.locator("summary").click();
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
  const itinerarySection = itinerary(page);
  for (const dayNumber of dayNumbers) {
    const dayItem = day(page, dayNumber);
    const dayInBlock = page.getByRole("listitem", { name: `Day ${dayNumber}`, exact: true, includeHidden: true });
    const block = itinerarySection.locator('li[aria-label^="Days "]', { has: dayInBlock });
    // oxlint-disable-next-line no-await-in-loop -- one day after another, as someone taps them
    if ((await block.count()) > 0) await openIfClosed(block);
    // oxlint-disable-next-line no-await-in-loop -- one day after another, as someone taps them
    await openIfClosed(dayItem);
  }
}
