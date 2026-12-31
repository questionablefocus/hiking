import type { Page } from "@playwright/test";

/** One of the planner's folds, by its title: "Stretch and direction", "Places near each night" or "Download GPX or print". */
export type PlannerFold = "Stretch and direction" | "Places near each night" | "Download GPX or print";

/** Opens a fold of the planner, as someone would by tapping its title; one already open stays open. */
export async function openFold(page: Page, title: PlannerFold) {
  const fold = page.locator("details", { has: page.getByRole("heading", { name: title, exact: true }) });
  if (await fold.evaluate((details: HTMLDetailsElement) => details.open)) return;
  await fold.locator("summary").click();
}
