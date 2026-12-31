import type { Page } from "@playwright/test";

/** Opens one of the route page's folded sections ("Stages", "More about the route" …) by its title. */
export async function openFold(page: Page, title: string) {
  await page
    .locator("summary")
    .filter({ hasText: new RegExp(`^${title}`) })
    .click();
}
