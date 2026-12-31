import { expect, type Locator, type Page, test } from "@playwright/test";

async function boxOf(locator: Locator) {
  const box = await locator.boundingBox();
  if (!box) throw new Error("The control isn't shown");
  return box;
}

/** The header's controls, as one row of touch targets, each fully on screen. */
async function expectOneRowOfTouchTargets(page: Page, controls: Locator[]) {
  const viewportWidth = page.viewportSize()?.width ?? 0;
  const boxes = await Promise.all(controls.map(boxOf));
  for (const box of boxes) {
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.y).toBe(boxes[0].y);
    expect(box.x + box.width).toBeLessThanOrEqual(viewportWidth);
  }
}

test("the header's controls are one row of touch targets, signed out and signed in", async ({ page }) => {
  await page.goto("/books");
  const header = page.getByRole("banner");
  const routeBooks = header.getByRole("link", { name: "Route books" });
  const settings = header.getByRole("link", { name: "Settings" });
  const signIn = header.getByRole("link", { name: "Sign in" });

  await expectOneRowOfTouchTargets(page, [routeBooks, settings, signIn]);

  await signIn.click();
  const accountMenu = header.getByLabel("Account: Test Person");
  await expect(accountMenu).toBeVisible();

  await expectOneRowOfTouchTargets(page, [routeBooks, settings, accountMenu]);
});
