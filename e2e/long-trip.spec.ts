import { expect, type Page, test } from "@playwright/test";

import { signInAsNewAccount } from "./support/accounts.ts";
import { openDays, openFold } from "./support/planner.ts";

test.beforeEach(async ({ page }) => {
  await signInAsNewAccount(page);
});

/** A made-up route as long as the Pacific Crest Trail (4,265 km), loaded locally by `pnpm db:seed:local`. */
const LONG_ROUTE_PLANNER = "/routes/long-test-trail/plan";
const WALKING_DAYS = 150;

function itinerary(page: Page) {
  return page.getByRole("region", { name: "Itinerary" });
}

function day(page: Page, dayNumber: number) {
  return itinerary(page).getByRole("listitem", { name: `Day ${dayNumber}`, exact: true, includeHidden: true });
}

async function pageScroll(page: Page): Promise<number> {
  return page.evaluate(() => window.scrollY);
}

/** Opens the planner on the long route and splits it into 150 walking days. */
async function planWholeTrail(page: Page) {
  await page.goto(LONG_ROUTE_PLANNER);
  await expect(itinerary(page)).toBeVisible({ timeout: 30_000 });
  const days = page.getByRole("region", { name: "Trip settings" }).getByRole("spinbutton", { name: "Days" });
  await days.fill(String(WALKING_DAYS));
  await days.press("Enter");
  await expect(itinerary(page)).toContainText(`${WALKING_DAYS} days · 4,265 km`);
}

test("a whole long-distance trail can be planned in 150 days, and every day reached and changed", async ({ page }) => {
  await planWholeTrail(page);

  const lastNight = day(page, WALKING_DAYS - 1);
  await openDays(page, WALKING_DAYS - 1);
  await expect(lastNight).toBeInViewport();
  const distanceToday = lastNight.getByRole("spinbutton", { name: "km today" });
  await distanceToday.fill("20");
  await distanceToday.press("Enter");

  await expect(lastNight).toContainText(`Day ${WALKING_DAYS - 1} · 20.0 km`);
  await expect(day(page, WALKING_DAYS)).toContainText("You've arrived");
  expect(await pageScroll(page), "the page scrolled: only the panel should").toBe(0);
});

test("a long trip lists its days in closed blocks of ten, each saying how far it goes", async ({ page }) => {
  await planWholeTrail(page);

  const blocks = itinerary(page).getByRole("listitem", { name: /^Days \d+ to \d+$/ });
  await expect(blocks).toHaveCount(WALKING_DAYS / 10);
  await expect(blocks.first()).toContainText(/Days 1 to 10\s*›?\s*28\d\.\d km/);
  await expect(day(page, 1)).toBeHidden();
  const itineraryBox = (await itinerary(page).boundingBox())!;
  expect(itineraryBox.height, "the itinerary is as long as its days, not its blocks").toBeLessThan(1500);

  await openDays(page, 15);
  await expect(day(page, 15)).toBeVisible();
  await expect(day(page, 1)).toBeHidden();
});

test("on a long trip, places are looked up only for the days opened", async ({ page }) => {
  const placesRequests: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/places?")) placesRequests.push(request.url());
  });
  await planWholeTrail(page);

  await openFold(page, "Places near each night");
  await page.getByRole("region", { name: "Trip settings" }).getByRole("button", { name: "Campsites" }).click();
  await openDays(page, 1);
  await expect.poll(() => placesRequests.length).toBeGreaterThan(0);
  const afterDayOne = placesRequests.length;
  await itinerary(page).getByRole("listitem", { name: "Days 91 to 100" }).locator(":scope > details > summary").click();
  await day(page, 100).scrollIntoViewIfNeeded();
  await expect(day(page, 100)).toBeInViewport();
  expect(placesRequests.length, "nights looked up before their days were opened").toBe(afterDayOne);
  await openDays(page, 100);
  await expect.poll(() => placesRequests.length).toBeGreaterThan(afterDayOne);

  console.log(`places requests: ${afterDayOne} for day 1, ${placesRequests.length} after opening day 100`);
  expect(afterDayOne, "more than day 1's night was looked up").toBe(1);
  expect(placesRequests.length).toBe(2);
  expect(await pageScroll(page)).toBe(0);
});

test("on a long trip, the profile numbers only as many nights as fit, evenly spaced", async ({ page }) => {
  await planWholeTrail(page);

  const nightNumbers = page.getByTestId("elevation-profile-days").locator("text");
  const numbers = (await nightNumbers.allTextContents()).map(Number);
  expect(numbers.length).toBeGreaterThan(2);
  expect(numbers.length, "every night numbered, running into each other").toBeLessThan(20);
  const step = numbers[0];
  expect(numbers).toEqual(numbers.map((_, index) => step * (index + 1)));
  const lefts = await nightNumbers.evaluateAll((texts) => texts.map((text) => text.getBoundingClientRect().left));
  const gaps = lefts.slice(1).map((left, index) => left - lefts[index]);
  expect(Math.min(...gaps)).toBeGreaterThanOrEqual(20);
});

test("a 150-day plan saves, and its page lists every day", async ({ page, isMobile }) => {
  test.skip(isMobile, "saving is the same on every device; the phone tests above cover the itinerary");
  await planWholeTrail(page);

  await page.getByRole("button", { name: "Save and share this plan" }).click();

  await expect(page).toHaveURL(/\/plans\/[A-Za-z0-9_-]{22}$/, { timeout: 30_000 });
  await expect(
    page.getByRole("heading", { level: 2, name: `${WALKING_DAYS}-day trip on the Long Test Trail` }),
  ).toBeVisible();
  await expect(day(page, WALKING_DAYS)).toContainText("You've arrived.");
  await expect(day(page, 1)).toContainText(/28\.\d km · ↑ \d/, { timeout: 30_000 });
});
