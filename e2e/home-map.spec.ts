import {
  expectHoverAndClickRouteLine,
  expectNoRoutePickedOut,
  expectRoutePickedOut,
  expectTapRouteLineTwiceToOpen,
  map,
  waitForMapToLoad,
} from "./support/map.ts";
import { expect, type Page, test } from "./support/test.ts";

const HADRIANS_WALL = { slug: "hadrians-wall-path", name: "Hadrian's Wall Path" };

function listedRoute(page: Page, name: string) {
  return page.getByRole("list", { name: "Routes" }).getByRole("listitem").filter({ hasText: name });
}

/** The home page with one route found by name, so its line is the only one on the map. */
async function findHadriansWall(page: Page) {
  await page.goto("/");
  await waitForMapToLoad(page);
  await page.getByRole("searchbox", { name: "Search routes by name" }).fill("hadrian");
  await expect(map(page)).toHaveAttribute("data-route-lines", "1");
}

test("pointing at a route in the list picks out its line on the map, and the other way round", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "a mouse only: tapping is the next test");
  await findHadriansWall(page);

  await expectHoverAndClickRouteLine(page, {
    routeItem: listedRoute(page, HADRIANS_WALL.name),
    slug: HADRIANS_WALL.slug,
    awayTarget: page.getByRole("searchbox", { name: "Search routes by name" }),
    expectedUrl: /\/routes\/hadrians-wall-path$/,
  });
});

test("focusing a route in the list picks out its line", async ({ page }) => {
  await findHadriansWall(page);
  const item = listedRoute(page, HADRIANS_WALL.name);

  await item.getByRole("link").focus();
  await expectRoutePickedOut(page, item, HADRIANS_WALL.slug);

  await item.getByRole("link").blur();
  await expectNoRoutePickedOut(page, item);
});

test("tapping a route's line picks out its list item, and tapping it again opens the route", async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, "a touchscreen only");
  await findHadriansWall(page);

  await expectTapRouteLineTwiceToOpen(page, {
    routeItem: listedRoute(page, HADRIANS_WALL.name),
    slug: HADRIANS_WALL.slug,
    stayUrl: /\/\?q=hadrian$/,
    expectedUrl: /\/routes\/hadrians-wall-path$/,
  });
});
