import { expect, type Locator, type Page, test } from "@playwright/test";

/** A published book of three seed routes that don't touch, loaded locally by `pnpm db:seed:local`. */
const TEST_BOOK_PATH = "/books/test-three-national-trails";
const BOOK_ROUTES = [
  { slug: "south-downs-way", name: "South Downs Way" },
  { slug: "cotswold-way", name: "Cotswold Way" },
  { slug: "hadrians-wall-path", name: "Hadrian's Wall Path" },
];
/** Longer than the gap between the taps of a double tap. */
const DOUBLE_TAP_INTERVAL_MS = 500;
/** Every main route in the seed's browsing overview. */
const OVERVIEW_ROUTE_COUNT = 9;

function map(page: Page) {
  return page.getByTestId("map");
}

function bookRoutes(page: Page) {
  return page.getByRole("list", { name: "Routes in this book" });
}

function bookRoute(page: Page, name: string) {
  return bookRoutes(page).getByRole("listitem").filter({ hasText: name });
}

async function openTestBook(page: Page) {
  await page.goto(TEST_BOOK_PATH);
  await expect(map(page)).toHaveAttribute("data-loaded", "true", { timeout: 20_000 });
}

/** Where on the screen the picked-out route's line is, from the map's record of it. */
async function highlightedLineOnScreen(mapElement: Locator): Promise<{ x: number; y: number }> {
  await expect(mapElement).toHaveAttribute("data-highlighted-route-pixel", /^\d+,\d+$/);
  const [x, y] = (await mapElement.getAttribute("data-highlighted-route-pixel"))!.split(",").map(Number);
  const mapBox = (await mapElement.boundingBox())!;
  return { x: mapBox.x + x, y: mapBox.y + y };
}

async function expectPickedOut(page: Page, { slug, name }: { slug: string; name: string }) {
  await expect(map(page)).toHaveAttribute("data-highlighted-route", slug);
  await expect(bookRoute(page, name)).toHaveAttribute("data-highlighted", "true");
}

/** Focusing the route's list item picks out its line, which is on the map. */
async function expectLineOnMapWhenFocused(page: Page, route: { slug: string; name: string }) {
  await bookRoute(page, route.name).getByRole("link").focus();
  await expectPickedOut(page, route);
  await expect(map(page)).toHaveAttribute("data-highlighted-route-pixel", /^\d+,\d+$/);
}

test("the map shows the book's routes, and only those", async ({ page }) => {
  await openTestBook(page);

  await expect(map(page)).toHaveAttribute("data-route-lines", String(BOOK_ROUTES.length));
  expect(BOOK_ROUTES.length).toBeLessThan(OVERVIEW_ROUTE_COUNT);
  for (const route of BOOK_ROUTES) {
    // oxlint-disable-next-line no-await-in-loop -- one route picked out at a time
    await expectLineOnMapWhenFocused(page, route);
  }
});

test("pointing at a route in the list picks out its line on the map, and the other way round", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "a mouse only: tapping is the next test");
  const cotswoldWay = BOOK_ROUTES[1];
  await openTestBook(page);
  await expect(map(page)).toHaveAttribute("data-route-lines", "3");

  await bookRoute(page, cotswoldWay.name).hover();
  await expectPickedOut(page, cotswoldWay);
  const lineOnScreen = await highlightedLineOnScreen(map(page));

  await page.getByRole("heading", { name: "Three National Trails (test book)" }).hover();
  await expect(map(page)).toHaveAttribute("data-highlighted-route", "");
  await expect(bookRoute(page, cotswoldWay.name)).toHaveAttribute("data-highlighted", "false");

  await page.mouse.move(lineOnScreen.x, lineOnScreen.y);
  await expectPickedOut(page, cotswoldWay);

  await page.mouse.click(lineOnScreen.x, lineOnScreen.y);
  await expect(page).toHaveURL(/\/routes\/cotswold-way$/);
});

test("tapping a route's line picks out its list item, and tapping it again opens the route", async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, "a touchscreen only");
  const hadriansWall = BOOK_ROUTES[2];
  await openTestBook(page);
  await expect(map(page)).toHaveAttribute("data-route-lines", "3");
  const link = bookRoute(page, hadriansWall.name).getByRole("link");
  await link.focus();
  const lineOnScreen = await highlightedLineOnScreen(map(page));
  await link.blur();
  await expect(map(page)).toHaveAttribute("data-highlighted-route", "");

  await page.touchscreen.tap(lineOnScreen.x, lineOnScreen.y);
  await expectPickedOut(page, hadriansWall);
  await expect(bookRoute(page, hadriansWall.name)).toBeInViewport();
  await expect(page).toHaveURL(new RegExp(`${TEST_BOOK_PATH}$`));

  // Two taps in quick succession are a double tap, which Safari doesn't turn into a second click.
  await page.waitForTimeout(DOUBLE_TAP_INTERVAL_MS);
  await page.touchscreen.tap(lineOnScreen.x, lineOnScreen.y);
  await expect(page).toHaveURL(/\/routes\/hadrians-wall-path$/);
});

test("the book's list still works when the map's route lines can't load", async ({ page }) => {
  await page.route("**/api/overview/**", (route) => route.abort());
  await openTestBook(page);

  await expect(bookRoutes(page).getByRole("link")).toHaveText(BOOK_ROUTES.map(({ name }) => new RegExp(name)));
  await expect(map(page)).toHaveAttribute("data-route-lines", "0");
  await bookRoute(page, "South Downs Way").getByRole("link").click();
  await expect(page).toHaveURL(/\/routes\/south-downs-way$/);
});
