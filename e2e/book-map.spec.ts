import { TEST_BOOK_PATH } from "./support/books.ts";
import {
  expectHoverAndClickRouteLine,
  expectRoutePickedOut,
  expectTapRouteLineTwiceToOpen,
  map,
  waitForMapToLoad,
} from "./support/map.ts";
import { expect, type Page, test } from "./support/test.ts";

const BOOK_ROUTES = [
  { slug: "south-downs-way", name: "South Downs Way" },
  { slug: "cotswold-way", name: "Cotswold Way" },
  { slug: "hadrians-wall-path", name: "Hadrian's Wall Path" },
];
/** Every main route in the seed's browsing overview. */
const OVERVIEW_ROUTE_COUNT = 9;

function bookRoutes(page: Page) {
  return page.getByRole("list", { name: "Routes in this book" });
}

function bookRoute(page: Page, name: string) {
  return bookRoutes(page).getByRole("listitem").filter({ hasText: name });
}

async function openTestBook(page: Page) {
  await page.goto(TEST_BOOK_PATH);
  await waitForMapToLoad(page);
}

/** Focusing the route's list item picks out its line, which is on the map. */
async function expectLineOnMapWhenFocused(page: Page, route: { slug: string; name: string }) {
  const item = bookRoute(page, route.name);
  await item.getByRole("link").focus();
  await expectRoutePickedOut(page, item, route.slug);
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

  await expectHoverAndClickRouteLine(page, {
    routeItem: bookRoute(page, cotswoldWay.name),
    slug: cotswoldWay.slug,
    awayTarget: page.getByRole("heading", { name: "Three National Trails (test book)" }),
    expectedUrl: /\/routes\/cotswold-way$/,
  });
});

test("tapping a route's line picks out its list item, and tapping it again opens the route", async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, "a touchscreen only");
  const hadriansWall = BOOK_ROUTES[2];
  await openTestBook(page);
  await expect(map(page)).toHaveAttribute("data-route-lines", "3");

  await expectTapRouteLineTwiceToOpen(page, {
    routeItem: bookRoute(page, hadriansWall.name),
    slug: hadriansWall.slug,
    stayUrl: new RegExp(`${TEST_BOOK_PATH}$`),
    expectedUrl: /\/routes\/hadrians-wall-path$/,
    assertItemInViewport: true,
  });
});

test("the book's list still works when the map's route lines can't load", async ({ page }) => {
  await page.route("**/api/overview/**", (route) => route.abort());
  await openTestBook(page);

  await expect(bookRoutes(page).getByRole("link")).toHaveText(BOOK_ROUTES.map(({ name }) => new RegExp(name)));
  await expect(map(page)).toHaveAttribute("data-route-lines", "0");
  await bookRoute(page, "South Downs Way").getByRole("link").click();
  await expect(page).toHaveURL(/\/routes\/south-downs-way$/);
});
