import { expect, type Locator } from "@playwright/test";

/**
 * Clicks a button that posts a form (joining a plan, removing someone) until what it does has happened (`done`, a quick
 * check): a click while the page is still hydrating can be lost. Only for forms that are safe to send twice.
 */
export async function submitUntil(button: Locator, done: () => Promise<void>) {
  await expect(async () => {
    if (await button.isVisible()) await button.click();
    await done();
  }).toPass({ timeout: 20_000 });
}
