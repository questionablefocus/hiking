import { expect, type Page } from "@playwright/test";

/** The "Places along the route" section of a route page. */
export function placesSection(page: Page) {
  return page.getByRole("region", { name: "Places along the route" });
}

/**
 * Makes sure kinds of place are on, by their chip labels ("Hostels and albergues", "Pubs" …), in order: unlike a plain
 * tap, it leaves a chip that's already on alone, and as a tap before the page has hydrated does nothing, it taps each
 * chip until it's on.
 */
export async function switchOn(page: Page, ...chips: string[]) {
  for (const chip of chips) {
    const button = placesSection(page).getByRole("button", { name: chip, exact: true });
    // oxlint-disable-next-line no-await-in-loop -- each chip is a separate tap, in order
    await expect(async () => {
      if ((await button.getAttribute("aria-pressed")) !== "true") await button.click();
      await expect(button).toHaveAttribute("aria-pressed", "true", { timeout: 1000 });
    }).toPass();
  }
}
