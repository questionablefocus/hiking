import { expect, type Page, test } from "@playwright/test";

import { DOUBLE_TAP_INTERVAL_MS, highlightedLineOnScreen } from "./support/route-lines";

const HADRIANS_WALL = { slug: "hadrians-wall-path", name: "Hadrian's Wall Path" };

function map(page: Page) {
  return page.getByTestId("map");
}

function listedRoute(page: Page, name: string) {
  return page.getByRole("list", { name: "Routes" }).getByRole("listitem").filter({ hasText: name });
}

/** The home page with one route found by name, so its line is the only one on the map. */
async function findHadriansWall(page: Page) {
  await page.goto("/");
  await expect(map(page)).toHaveAttribute("data-loaded", "true", { timeout: 20_000 });
  await page.getByRole("searchbox", { name: "Search routes by name" }).fill("hadrian");
  await expect(map(page)).toHaveAttribute("data-route-lines", "1");
}

async function expectPickedOut(page: Page) {
  await expect(map(page)).toHaveAttribute("data-highlighted-route", HADRIANS_WALL.slug);
  await expect(listedRoute(page, HADRIANS_WALL.name)).toHaveAttribute("data-highlighted", "true");
}

async function expectNothingPickedOut(page: Page) {
  await expect(map(page)).toHaveAttribute("data-highlighted-route", "");
  await expect(listedRoute(page, HADRIANS_WALL.name)).toHaveAttribute("data-highlighted", "false");
}

test("pointing at a route in the list picks out its line on the map, and the other way round", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "a mouse only: tapping is the next test");
  await findHadriansWall(page);

  await listedRoute(page, HADRIANS_WALL.name).hover();
  await expectPickedOut(page);
  const lineOnScreen = await highlightedLineOnScreen(map(page));

  await page.getByRole("searchbox", { name: "Search routes by name" }).hover();
  await expectNothingPickedOut(page);

  await page.mouse.move(lineOnScreen.x, lineOnScreen.y);
  await expectPickedOut(page);

  await page.mouse.click(lineOnScreen.x, lineOnScreen.y);
  await expect(page).toHaveURL(/\/routes\/hadrians-wall-path$/);
});

test("focusing a route in the list picks out its line", async ({ page }) => {
  await findHadriansWall(page);

  await listedRoute(page, HADRIANS_WALL.name).getByRole("link").focus();
  await expectPickedOut(page);

  await listedRoute(page, HADRIANS_WALL.name).getByRole("link").blur();
  await expectNothingPickedOut(page);
});

test("tapping a route's line picks out its list item, and tapping it again opens the route", async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, "a touchscreen only");
  await findHadriansWall(page);
  const link = listedRoute(page, HADRIANS_WALL.name).getByRole("link");
  await link.focus();
  const lineOnScreen = await highlightedLineOnScreen(map(page));
  await link.blur();
  await expectNothingPickedOut(page);

  await page.touchscreen.tap(lineOnScreen.x, lineOnScreen.y);
  await expectPickedOut(page);
  await expect(page).toHaveURL(/\/\?q=hadrian$/);

  // Two taps in quick succession are a double tap, which Safari doesn't turn into a second click.
  await page.waitForTimeout(DOUBLE_TAP_INTERVAL_MS);
  await page.touchscreen.tap(lineOnScreen.x, lineOnScreen.y);
  await expect(page).toHaveURL(/\/routes\/hadrians-wall-path$/);
});
