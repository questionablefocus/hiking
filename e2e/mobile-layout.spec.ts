import { expect, type Locator, type Page, test } from "@playwright/test";

import { openPlannerSignedIn } from "./support/accounts.ts";
import { haveChosenPlaces } from "./support/places.ts";
import { openDays, openFold } from "./support/planner.ts";

/** A published book of three seed routes, loaded locally by `pnpm db:seed:local`. */
const TEST_BOOK_PATH = "/books/test-three-national-trails";

async function boundingBoxOf(locator: Locator) {
  const box = await locator.boundingBox();
  if (!box) throw new Error(`${locator} is not on screen`);
  return box;
}

function routePanel(page: Page) {
  return page.getByRole("region", { name: "Route panel" });
}

function sheetHandle(page: Page) {
  return routePanel(page).getByRole("button", { name: /^(Expand|Collapse) panel$/ });
}

function settings(page: Page) {
  return page.getByRole("region", { name: "Trip settings" });
}

function itinerary(page: Page) {
  return page.getByRole("region", { name: "Itinerary" });
}

function day(page: Page, dayNumber: number) {
  return itinerary(page).getByRole("listitem", { name: `Day ${dayNumber}`, exact: true, includeHidden: true });
}

async function pageMeasurements(page: Page) {
  return page.evaluate(() => ({
    scrollY: window.scrollY,
    pageHeight: document.scrollingElement?.scrollHeight ?? 0,
    viewportHeight: window.innerHeight,
  }));
}

/**
 * The page itself never scrolls: it's exactly as tall as the screen, and only the panel's content scrolls.
 * So the map and panel stay where they are, and the element just used is in view inside the panel.
 */
async function expectPageToStayPut(page: Page, usedElement: Locator) {
  await expect.poll(async () => (await pageMeasurements(page)).scrollY, { message: "the page scrolled" }).toBe(0);
  const { pageHeight, viewportHeight } = await pageMeasurements(page);
  expect(pageHeight, "the page is taller than the screen, so it can scroll").toBeLessThanOrEqual(viewportHeight);

  const panelBox = await boundingBoxOf(routePanel(page));
  expect(panelBox.y, "the panel starts above the top of the screen").toBeGreaterThanOrEqual(0);
  expect(panelBox.y + panelBox.height, "the panel runs off the bottom of the screen").toBeLessThanOrEqual(
    viewportHeight + 1,
  );

  await expect(usedElement).toBeInViewport();
  const usedBox = await boundingBoxOf(usedElement);
  expect(usedBox.y + usedBox.height, "the element used is above the panel").toBeGreaterThan(panelBox.y);
  expect(usedBox.y, "the element used is below the panel").toBeLessThan(panelBox.y + panelBox.height);
}

async function expectSheetHandleOnScreen(page: Page) {
  await expect(sheetHandle(page)).toBeInViewport({ ratio: 1 });
}

/** Taps a field, as a thumb would to bring up the on-screen keyboard, then types a value and presses Enter. */
async function typeIntoField(field: Locator, value: string) {
  await field.tap();
  await field.fill(value);
  await field.press("Enter");
}

/** The map's OpenStreetMap credit is fully on screen, above the sheet wherever the sheet is. */
async function expectMapCreditsAboveSheet(page: Page) {
  const credits = page.locator(".maplibregl-ctrl-attrib").getByRole("link", { name: "© OpenStreetMap" });
  await expect(credits).toBeInViewport({ ratio: 1 });
  const creditsBox = await boundingBoxOf(credits);
  const sheetPosition = await routePanel(page).getAttribute("data-sheet-position");
  expect(creditsBox.y + creditsBox.height, `credits covered with the sheet ${sheetPosition}`).toBeLessThanOrEqual(
    (await boundingBoxOf(routePanel(page))).y,
  );
}

/** Moves the sheet on to its next position with its handle, as a keyboard would, and checks it got there. */
async function moveSheetTo(page: Page, position: "peek" | "half" | "full") {
  await sheetHandle(page).press("Enter");
  await expect(routePanel(page)).toHaveAttribute("data-sheet-position", position);
}

/** Moves the sheet from half open through full and collapsed and back, checking the page at each position. */
async function moveSheetThroughEveryPosition(page: Page, checkPage: () => Promise<void>) {
  for (const position of ["full", "peek", "half"] as const) {
    // oxlint-disable-next-line no-await-in-loop -- the sheet moves one position at a time, in order
    await moveSheetTo(page, position).then(checkPage);
  }
}

/** The page hasn't scrolled, and the sheet is on screen with its handle, below the map's credits. */
async function expectSheetOnScreenBelowMapCredits(page: Page) {
  await expect.poll(async () => (await pageMeasurements(page)).scrollY, { message: "the page scrolled" }).toBe(0);
  await expectSheetHandleOnScreen(page);
  await expectMapCreditsAboveSheet(page);
  const panelBox = await boundingBoxOf(routePanel(page));
  expect(panelBox.y + panelBox.height, "the sheet runs off the bottom of the screen").toBeLessThanOrEqual(
    (await pageMeasurements(page)).viewportHeight + 1,
  );
}

test.describe("on a phone", () => {
  test.skip(({ isMobile }) => !isMobile, "mobile layout only");

  test("planning a trip keeps the map and bottom sheet in place, scrolling only the sheet", async ({ page }) => {
    await openPlannerSignedIn(page);
    await expectPageToStayPut(page, page.getByRole("heading", { name: "Plan a trip" }));
    await expectSheetHandleOnScreen(page);

    await test.step("type a number of days", async () => {
      const daysField = settings(page).getByRole("spinbutton", { name: "Days" });
      await typeIntoField(daysField, "9");
      await expect(itinerary(page)).toContainText("9 days");
      await expectPageToStayPut(page, daysField);
    });

    await test.step("type a distance a day", async () => {
      const distanceADay = settings(page).getByRole("spinbutton", { name: "km a day" });
      await typeIntoField(distanceADay, "25");
      await expect(itinerary(page)).toContainText("7 days");
      await expectPageToStayPut(page, distanceADay);
    });

    await test.step("choose to walk in reverse", async () => {
      await openFold(page, "Stretch and direction");
      const reverse = settings(page).getByText("Reverse", { exact: true });
      await reverse.tap();
      await expect(day(page, 1)).toContainText("163.6 km to");
      await expectPageToStayPut(page, reverse);
    });

    await test.step("switch on a kind of place and a wider distance", async () => {
      await openFold(page, "Places near each night");
      const campsites = settings(page).getByRole("button", { name: "Campsites" });
      await campsites.tap();
      await expectPageToStayPut(page, campsites);
      const wider = settings(page).getByText("2 km", { exact: true });
      await wider.tap();
      await expectPageToStayPut(page, wider);
    });

    await test.step("star a place", async () => {
      await openDays(page, 1);
      const firstStar = itinerary(page)
        .getByRole("button", { name: /^Star / })
        .first();
      await expect(firstStar).toBeVisible({ timeout: 20_000 });
      const starLabel = (await firstStar.getAttribute("aria-label"))!;
      await firstStar.tap();
      const star = itinerary(page).getByRole("button", { name: starLabel, exact: true }).first();
      await expect(star).toHaveAttribute("aria-pressed", "true");
      await expectPageToStayPut(page, star);
    });

    await test.step("add a rest day", async () => {
      await openDays(page, 2);
      const restDay = day(page, 2).getByLabel("Rest day after this night");
      // The night's places come in above the checkbox as it comes into view: wait for them, as a reader would.
      await restDay.scrollIntoViewIfNeeded();
      await expect(day(page, 2).getByText("Looking for places…")).toBeHidden();
      await restDay.scrollIntoViewIfNeeded();
      await restDay.tap();
      await expect(itinerary(page)).toContainText("including 1 rest day");
      await expectPageToStayPut(page, restDay);
    });

    await test.step("type a day's distance", async () => {
      await openDays(page, 4);
      const distanceToday = day(page, 4).getByRole("spinbutton", { name: "km today" });
      await typeIntoField(distanceToday, "15");
      await expect(distanceToday).toHaveValue("15");
      await expectPageToStayPut(page, distanceToday);

      await typeIntoField(distanceToday, "999");
      const limit = day(page, 4).getByRole("status");
      await expect(limit).toHaveText(/^At most /);
      await expectPageToStayPut(page, distanceToday);
      await expectPageToStayPut(page, limit);
    });

    await test.step("drag a day's end", async () => {
      await openDays(page, 6);
      const dayEnd = day(page, 6).getByRole("slider", { name: /^Move this day's end/ });
      await dayEnd.scrollIntoViewIfNeeded();
      const box = await boundingBoxOf(dayEnd);
      await page.touchscreen.tap(box.x + box.width * 0.3, box.y + box.height / 2);
      await expectPageToStayPut(page, dayEnd);
    });

    await expectSheetHandleOnScreen(page);

    await test.step("save the plan", async () => {
      await page.getByRole("button", { name: "Save and share this plan" }).tap();
      await expect(page).toHaveURL(/\/plans\/[A-Za-z0-9_-]{22}$/, { timeout: 30_000 });
      await expectPageToStayPut(page, page.getByRole("heading", { level: 2, name: /-day trip on the / }));
      await expectSheetHandleOnScreen(page);
    });
  });

  test("picking places along a route keeps the page in place", async ({ page }) => {
    await haveChosenPlaces(page, ["campsite", "water"]);
    await page.goto("/routes/south-downs-way");
    const places = page.getByRole("region", { name: "Places along the route" });

    const showAll = places.getByRole("button", { name: /^Show all/ });
    await showAll.tap();
    const lastPlace = places.getByRole("list", { name: "Places along the route" }).getByRole("button").last();
    await lastPlace.tap();
    await expect(lastPlace).toHaveAttribute("aria-pressed", "true");
    await expectPageToStayPut(page, lastPlace);
    await expectSheetHandleOnScreen(page);
  });

  test("the map's data credits stay visible in every sheet position on the planner", async ({ page }) => {
    await openPlannerSignedIn(page);
    await expect(page.getByTestId("map")).toHaveAttribute("data-loaded", "true", { timeout: 20_000 });

    await moveSheetThroughEveryPosition(page, () => expectMapCreditsAboveSheet(page));
  });

  test("reading a route book scrolls only the sheet, with the map's credits always visible", async ({ page }) => {
    await page.goto(TEST_BOOK_PATH);
    await expect(page.getByTestId("map")).toHaveAttribute("data-route-lines", "3", { timeout: 20_000 });
    await expect(routePanel(page)).toHaveAttribute("data-sheet-position", "half");
    await expectMapCreditsAboveSheet(page);

    const lastRoute = page.getByRole("list", { name: "Routes in this book" }).getByRole("link").last();
    await lastRoute.scrollIntoViewIfNeeded();
    await expectPageToStayPut(page, lastRoute);

    await moveSheetThroughEveryPosition(page, () => expectSheetOnScreenBelowMapCredits(page));
  });
});

test.describe("on desktop", () => {
  test.skip(({ isMobile }) => isMobile, "desktop layout only");

  test("planning a trip scrolls only the side panel, never the page", async ({ page }) => {
    await openPlannerSignedIn(page);

    const daysField = settings(page).getByRole("spinbutton", { name: "Days" });
    await daysField.fill("9");
    await daysField.press("Enter");
    await expectPageToStayPut(page, daysField);

    await openFold(page, "Stretch and direction");
    const reverse = settings(page).getByText("Reverse", { exact: true });
    await reverse.click();
    await expectPageToStayPut(page, reverse);

    const save = page.getByRole("button", { name: "Save and share this plan" });
    await save.scrollIntoViewIfNeeded();
    await expectPageToStayPut(page, save);

    const panelBox = await boundingBoxOf(routePanel(page));
    const mapBox = await boundingBoxOf(page.getByTestId("map"));
    expect(panelBox.x + panelBox.width).toBeLessThanOrEqual(mapBox.x);
    expect(panelBox.height).toBeCloseTo(mapBox.height, 0);
  });
});

for (const [pageName, open] of [
  ["home page", (page: Page) => page.goto("/")],
  ["route page", (page: Page) => page.goto("/routes/south-downs-way")],
  ["planner", openPlannerSignedIn],
  ["route book", (page: Page) => page.goto(TEST_BOOK_PATH)],
] as const) {
  test(`nothing inside the ${pageName} can make the page itself scroll`, async ({ page }) => {
    await open(page);
    await routePanel(page).evaluate((panel) => {
      const strayContent = document.createElement("div");
      strayContent.style.cssText = "position: absolute; top: 5000px; width: 1px; height: 1px;";
      panel.append(strayContent);
    });

    await page.evaluate(() => window.scrollTo(0, 5000));

    const { scrollY, pageHeight, viewportHeight } = await pageMeasurements(page);
    expect(pageHeight, "the page is taller than the screen, so it can scroll").toBeLessThanOrEqual(viewportHeight);
    expect(scrollY, "the page scrolled").toBe(0);
  });
}
