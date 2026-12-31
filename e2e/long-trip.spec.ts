import { expect, type Page, test } from "@playwright/test";

import { signInAsNewAccount } from "./support/accounts.ts";
import { openFold } from "./support/planner.ts";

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
  return itinerary(page).getByRole("listitem", { name: `Day ${dayNumber}`, exact: true });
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
  await lastNight.scrollIntoViewIfNeeded();
  await expect(lastNight).toBeInViewport();
  const distanceToday = lastNight.getByRole("spinbutton", { name: "km today" });
  await distanceToday.fill("20");
  await distanceToday.press("Enter");

  await expect(lastNight).toContainText("20.0 km ·");
  await expect(day(page, WALKING_DAYS)).toContainText("You've arrived.");
  expect(await pageScroll(page), "the page scrolled: only the panel should").toBe(0);
});

test("on a long trip, places are looked up a screenful of nights at a time", async ({ page }) => {
  const placesRequests: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/places?")) placesRequests.push(request.url());
  });
  await planWholeTrail(page);

  await openFold(page, "Places near each night");
  await page.getByRole("region", { name: "Trip settings" }).getByRole("button", { name: "Campsites" }).click();
  await day(page, 1).scrollIntoViewIfNeeded();
  await expect.poll(() => placesRequests.length).toBeGreaterThan(0);
  const nearOpening = placesRequests.length;
  await day(page, 100).scrollIntoViewIfNeeded();
  await expect.poll(() => placesRequests.length).toBeGreaterThan(nearOpening);

  console.log(`places requests: ${nearOpening} near the start, ${placesRequests.length} after jumping to day 100`);
  expect(nearOpening, "every night was looked up at once").toBeLessThan(20);
  expect(placesRequests.length).toBeLessThan(40);
  expect(await pageScroll(page)).toBe(0);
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
