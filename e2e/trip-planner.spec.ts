import { readFile } from "node:fs/promises";

import { signInAsNewAccount } from "./support/accounts.ts";
import { boundingBoxOf, map } from "./support/map.ts";
import {
  day,
  itinerary,
  openDays,
  openFold,
  openPlanner,
  saveCurrentPlan,
  setDays,
  settings,
} from "./support/planner.ts";
import { chooseDistanceUnits, haveChosenSettings } from "./support/settings.ts";
import { expect, type Page, test } from "./support/test.ts";

test.beforeEach(async ({ page }) => {
  await signInAsNewAccount(page);
});

/** Opens every day of the itinerary in turn, as someone reading it would: each night's places are looked up as it opens. */
async function openEveryDay(page: Page) {
  const closedDay = itinerary(page).locator("li > details:not([open]) > summary").first();
  // oxlint-disable-next-line no-await-in-loop -- one day after another, as a reader opens them
  while (await closedDay.isVisible()) await closedDay.click();
}

test("planning a trip from a route page splits the South Downs Way into 7 days, with a stop each night", async ({
  page,
}) => {
  await page.goto("/routes/south-downs-way");
  await page.getByRole("link", { name: "Plan a trip" }).click();

  await expect(page).toHaveURL(/\/routes\/south-downs-way\/plan$/);
  await expect(itinerary(page)).toContainText("7 days · 163.6 km", { timeout: 20_000 });
  await expect(itinerary(page).getByText(/^Night \d$/)).toHaveText([1, 2, 3, 4, 5, 6].map((night) => `Night ${night}`));
  await expect(day(page, 7)).toContainText("You've arrived");
});

test("a different number of days re-splits the trip, and so does a distance a day", async ({ page }) => {
  await openPlanner(page);

  await setDays(page, "9");
  await expect(itinerary(page)).toContainText("9 days · 163.6 km");

  const distanceADay = settings(page).getByRole("spinbutton", { name: "km a day" });
  await distanceADay.fill("30");
  await distanceADay.press("Enter");
  await expect(itinerary(page)).toContainText("6 days · 163.6 km");
  await expect(settings(page).getByRole("spinbutton", { name: "Days" })).toHaveValue("6");
});

test("walking in reverse starts at the far end", async ({ page }) => {
  await openPlanner(page);

  await openFold(page, "Stretch and direction");
  await settings(page).getByText("Reverse", { exact: true }).click();

  await expect(day(page, 1)).toContainText("163.6 km to");
});

test("a rest day adds a day without adding distance, and stays when the trip is re-split", async ({ page }) => {
  await openPlanner(page);

  await openDays(page, 3);
  await day(page, 3).getByLabel("Rest day after this night").check();

  await expect(itinerary(page)).toContainText("8 days · including 1 rest day · 163.6 km");
  await expect(day(page, 4)).toContainText("Day 4: rest day");

  const daysField = settings(page).getByRole("spinbutton", { name: "Days" });
  await daysField.selectText();
  await daysField.pressSequentially("10");
  await daysField.press("Enter");

  await expect(itinerary(page)).toContainText("11 days · including 1 rest day · 163.6 km");
  await expect(day(page, 4)).toContainText("Day 4: rest day");
});

test("places near each night are looked up only once a kind is switched on, and only for the days opened", async ({
  page,
}) => {
  const placesRequests: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/places?")) placesRequests.push(request.url());
  });
  await openPlanner(page);
  await setDays(page, "20");
  await expect(itinerary(page).getByText("Switch on kinds of place to see what's near this stop.")).toHaveCount(19);
  await expect(day(page, 1), "places found, before any kind is switched on").not.toContainText("places");
  expect(placesRequests).toEqual([]);

  await openFold(page, "Places near each night");
  await settings(page).getByRole("button", { name: "Campsites" }).click();
  await openDays(page, 1);
  await expect.poll(() => placesRequests.length).toBeGreaterThan(0);
  const nearMarks = () => new Set(placesRequests.map((url) => new URL(url).searchParams.get("near")));
  await expect(day(page, 1)).toContainText(/Night 1 · (no places|\d+ places?)/);
  expect(nearMarks().size, "nights looked up before their days were opened").toBe(1);
  await expect(day(page, 19), "a night not looked up yet").toContainText("Looking for places…");

  await openEveryDay(page);

  await expect.poll(() => nearMarks().size).toBe(19);
  expect(placesRequests).toHaveLength(19);
  for (const url of placesRequests) expect(new URL(url).searchParams.get("near")).toMatch(/^\d+(\.5)?$/);
  await expect(
    itinerary(page)
      .getByRole("button", { name: /^Star / })
      .first(),
  ).toBeVisible({ timeout: 20_000 });
});

test("switching off the last place category in the planner clears map place markers", async ({ page }) => {
  await openPlanner(page);
  await openFold(page, "Places near each night");
  const campsites = settings(page).getByRole("button", { name: "Campsites" });
  await campsites.click();
  await openDays(page, 1, 2);
  await expect(map(page)).not.toHaveAttribute("data-places", "0", { timeout: 20_000 });

  await campsites.click();
  await expect(campsites).toHaveAttribute("aria-pressed", "false");
  await expect(map(page)).toHaveAttribute("data-places", "0");
});

test("unnamed places are told apart by where they are, near each night, when starred and in the saved summary", async ({
  page,
}) => {
  await chooseDistanceUnits(page, "Miles");
  await openPlanner(page);
  await openFold(page, "Places near each night");
  await settings(page).getByRole("button", { name: "Water" }).click();
  await openEveryDay(page);
  const unnamedStars = itinerary(page).getByRole("button", { name: /^Star Water point at mile \d+\.\d$/ });
  await expect(unnamedStars.first()).toBeVisible({ timeout: 20_000 });
  const label = (await unnamedStars.first().getAttribute("aria-label"))!.replace(/^Star /, "");
  await expect(itinerary(page).getByText(/^Drinking water$/)).toHaveCount(0);

  await unnamedStars.first().click();
  await saveCurrentPlan(page);

  await expect(itinerary(page).getByRole("list", { name: /^Options for night \d$/ })).toContainText(label);
});

test("a starred place stays with the plan when the days change, under other starred places", async ({ page }) => {
  await openPlanner(page);
  await openFold(page, "Places near each night");
  await settings(page).getByRole("button", { name: "Campsites" }).click();
  await openEveryDay(page);
  const starButtons = itinerary(page).getByRole("button", { name: /^Star / });
  await expect(starButtons.first()).toBeVisible({ timeout: 20_000 });
  const starName = (await starButtons.first().getAttribute("aria-label"))!;
  const starFor = (scope: ReturnType<typeof itinerary>) => scope.getByRole("button", { name: starName, exact: true });

  await starFor(itinerary(page)).first().click();
  await expect(starFor(itinerary(page)).first()).toHaveAttribute("aria-pressed", "true");

  await setDays(page, "3");
  const otherStarred = itinerary(page).getByRole("region", { name: "Other starred places" });
  await expect(starFor(otherStarred)).toHaveAttribute("aria-pressed", "true");

  await starFor(otherStarred).click();
  await expect(otherStarred).toBeHidden();
});

test("a trip can start part way along, at a point chosen on the profile", async ({ page }) => {
  await openPlanner(page);
  const profile = page.getByRole("slider", { name: /^Elevation profile, / });
  const box = await boundingBoxOf(profile);
  await profile.click({ position: { x: box.width / 2, y: box.height / 2 } });

  await openFold(page, "Stretch and direction");
  await settings(page)
    .getByRole("button", { name: /^Start at / })
    .click();

  await expect(settings(page)).toContainText(/From 8\d\.\d km to 163\.6 km/);
  await expect(itinerary(page)).not.toContainText("· 163.6 km ·");
});

test("a trip can finish part way along, at a point chosen on the profile, and reset to the whole route", async ({
  page,
}) => {
  await openPlanner(page);
  const profile = page.getByRole("slider", { name: /^Elevation profile, / });
  const box = await boundingBoxOf(profile);
  await profile.click({ position: { x: box.width / 2, y: box.height / 2 } });

  await openFold(page, "Stretch and direction");
  await settings(page)
    .getByRole("button", { name: /^Finish at / })
    .click();

  await expect(settings(page)).toContainText(/From 0\.0 km to 8\d\.\d km/);
  await expect(itinerary(page)).not.toContainText("· 163.6 km ·");
  await expect(settings(page).getByRole("spinbutton", { name: "Days" })).toHaveValue("4");

  await settings(page).getByRole("button", { name: "Whole route" }).click();
  await expect(settings(page)).toContainText("From 0.0 km to 163.6 km");
  await expect(itinerary(page)).toContainText("7 days · 163.6 km");
});

/** Starts the trip at the middle of the elevation profile, and gives the new stretch's length in km. */
async function startHalfWay(page: Page): Promise<number> {
  const profile = page.getByRole("slider", { name: /^Elevation profile, / });
  const box = await boundingBoxOf(profile);
  await profile.click({ position: { x: box.width / 2, y: box.height / 2 } });
  await openFold(page, "Stretch and direction");
  await settings(page)
    .getByRole("button", { name: /^Start at / })
    .click();
  const stretch = settings(page).getByText(/^From .* along the route \((.*) km\)$/);
  return Number((await stretch.textContent())!.match(/\(([\d.]+) km\)$/)![1]);
}

test("a stretch is planned at the usual distance a day chosen in settings, not the days planned before", async ({
  page,
}) => {
  await haveChosenSettings(page, { newPlanDays: "usualDistance", usualDayDistanceM: 20000 });
  await openPlanner(page);
  const days = settings(page).getByRole("spinbutton", { name: "Days" });
  await expect(days).toHaveValue("9");

  const stretchKm = await startHalfWay(page);

  await expect(days).toHaveValue(String(Math.ceil(stretchKm / 20)));
});

test("a stretch is planned in the route's recommended days for that stretch, when those are chosen in settings", async ({
  page,
}) => {
  await openPlanner(page);
  const days = settings(page).getByRole("spinbutton", { name: "Days" });
  await expect(days).toHaveValue("7");

  await startHalfWay(page);
  await expect(days).toHaveValue("4");

  await settings(page).getByRole("button", { name: "Whole route" }).click();
  await expect(days).toHaveValue("7");
});

test("the profile numbers every night of a short trip", async ({ page }) => {
  await openPlanner(page);

  await expect(page.getByTestId("elevation-profile-days").locator("text")).toHaveText(["1", "2", "3", "4", "5", "6"]);
});

test("the map shows each day's stretch and the nights between them", async ({ page }) => {
  await openPlanner(page);

  const mapElement = map(page);
  await expect(mapElement).toHaveAttribute("data-trip-days", "7", { timeout: 20_000 });
  await expect(mapElement).toHaveAttribute("data-trip-nights", "6");
});

test("dragging a day's end along its profile ends the day sooner and re-plans the next", async ({ page }) => {
  await openPlanner(page);
  await openDays(page, 1);
  const firstDay = day(page, 1);
  const slider = firstDay.getByRole("slider", { name: /^Move this day's end/ });
  const before = await slider.inputValue();

  await slider.focus();
  await page.keyboard.down("PageDown");
  await page.keyboard.up("PageDown");

  await expect
    .poll(async () => Number(await firstDay.getByRole("slider", { name: /^Move this day's end/ }).inputValue()))
    .toBeLessThan(Number(before) - 2000);
  const firstDayEnd = (await firstDay.textContent())!.match(/to (\d+\.\d) km/)![1];
  await expect(day(page, 2)).toContainText(`${firstDayEnd} km to`);
});

test("typing a day's distance ends the day there, in the units chosen, and re-splits the days after it", async ({
  page,
}) => {
  await chooseDistanceUnits(page, "Miles");
  await openPlanner(page);
  await openDays(page, 1, 2, 3);
  const distanceToday = day(page, 1).getByRole("spinbutton", { name: "mi today" });

  await distanceToday.fill("10");
  await distanceToday.press("Enter");

  await expect(day(page, 1)).toContainText("Day 1 · 10.0 mi");
  await expect(day(page, 2)).toContainText("10.0 mi to");
  const laterDayLength = (dayNumber: number) =>
    day(page, dayNumber).getByRole("spinbutton", { name: "mi today" }).inputValue();
  expect(await laterDayLength(2)).toBe(await laterDayLength(3));
  await expect(itinerary(page)).toContainText("7 days · 101.6 mi");
  await expect(distanceToday).toBeFocused();
});

test("a typed day can reach past the next day's end, snapped to the same 100 m steps as dragging", async ({ page }) => {
  await openPlanner(page);
  await openDays(page, 1);
  const distanceToday = day(page, 1).getByRole("spinbutton", { name: "km today" });

  await distanceToday.fill("60.04");
  await distanceToday.press("Enter");

  await expect(distanceToday).toHaveValue("60");
  await expect(day(page, 1)).toContainText("Day 1 · 60.0 km");
  await expect(day(page, 2)).toContainText("60.0 km to");
  await expect(itinerary(page)).toContainText("7 days · 163.6 km");
});

test("a day's distance that leaves no room for the days after it isn't used, and says how far the day can go", async ({
  page,
}) => {
  await openPlanner(page);
  await openDays(page, 1);
  const distanceToday = day(page, 1).getByRole("spinbutton", { name: "km today" });
  const before = await distanceToday.inputValue();

  await distanceToday.fill("163");
  await distanceToday.press("Enter");

  await expect(distanceToday).toHaveValue(before);
  await expect(day(page, 2)).toContainText(`${before} km to`);
  await expect(day(page, 1).getByRole("status")).toHaveText("At most 160.5");

  await distanceToday.fill("0");
  await expect(day(page, 1).getByRole("status")).toBeHidden();
  await distanceToday.press("Enter");
  await expect(day(page, 1).getByRole("status")).toHaveText("At least 0.5");
});

test("downloads the plan as GPX, one track with the nights or a track for each day", async ({ page }) => {
  await openPlanner(page);
  const exportsSection = page.getByRole("region", { name: "Take it with you" });
  await openFold(page, "Download GPX or print");

  const oneTrackDownload = page.waitForEvent("download");
  await exportsSection.getByRole("button", { name: "GPX: one track, nights as waypoints" }).click();
  const oneTrack = await oneTrackDownload;
  expect(oneTrack.suggestedFilename()).toBe("south-downs-way-trip.gpx");
  const oneTrackGpx = await readFile(await oneTrack.path(), "utf8");
  expect(oneTrackGpx.match(/<trk>/g)).toHaveLength(1);
  expect(oneTrackGpx.match(/<wpt /g)).toHaveLength(6);
  expect(oneTrackGpx).toContain("© OpenStreetMap contributors, available under the Open Database License (ODbL) 1.0");

  const perDayDownload = page.waitForEvent("download");
  await exportsSection.getByRole("button", { name: "GPX: a track for each day" }).click();
  const perDay = await perDayDownload;
  expect(perDay.suggestedFilename()).toBe("south-downs-way-trip-by-day.gpx");
  expect((await readFile(await perDay.path(), "utf8")).match(/<trk>/g)).toHaveLength(7);
});

test("prints just the itinerary", async ({ page }) => {
  await openPlanner(page);

  await page.emulateMedia({ media: "print" });

  await expect(itinerary(page)).toBeVisible();
  await expect(map(page)).toBeHidden();
  await expect(settings(page)).toBeHidden();
  await expect(page.getByRole("region", { name: "Take it with you" })).toBeHidden();
  await expect(page.getByRole("region", { name: "Save and share" })).toBeHidden();
});

test("shows a clear error when saving a plan fails with 429 or 500, and lets the user retry", async ({ page }) => {
  await openPlanner(page);
  let attempt = 0;
  await page.route("**/api/plans", async (route) => {
    if (route.request().method() !== "POST") {
      await route.fallback();
      return;
    }
    attempt += 1;
    if (attempt === 1) {
      await route.fulfill({
        status: 429,
        contentType: "application/json",
        body: JSON.stringify({ error: "Too many plans saved from here just now. Try again in a minute." }),
      });
      return;
    }
    if (attempt === 2) {
      await route.fulfill({ status: 500, body: "Internal Server Error" });
      return;
    }
    await route.fallback();
  });

  const saveSection = page.getByRole("region", { name: "Save and share" });
  const saveButton = saveSection.getByRole("button", { name: "Save and share this plan" });

  await saveButton.click();
  await expect(saveSection.locator("output")).toHaveText(
    "Too many plans saved from here just now. Try again in a minute.",
  );
  await expect(page).toHaveURL(/\/routes\/south-downs-way\/plan$/);

  await saveButton.click();
  await expect(saveSection.locator("output")).toHaveText("Couldn't save the plan. Please try again.");
  await expect(page).toHaveURL(/\/routes\/south-downs-way\/plan$/);

  await saveButton.click();
  await expect(page).toHaveURL(/\/plans\/[A-Za-z0-9_-]{22}$/, { timeout: 30_000 });
  await expect(page.getByRole("heading", { level: 2, name: "7-day trip on the South Downs Way" })).toBeVisible();
});

test("failing to load the route profile in the planner shows an error with retry, and retrying loads the itinerary", async ({
  page,
}) => {
  let failProfile = true;
  await page.route("**/api/routes/south-downs-way/profile", async (route) => {
    if (failProfile) {
      await route.fulfill({ status: 500, body: "Internal error" });
      return;
    }
    await route.fallback();
  });

  await page.goto("/routes/south-downs-way/plan");
  const alert = page.getByRole("alert");
  await expect(alert).toContainText(
    "Couldn't load the route's elevation profile, which the planner needs to split the trip.",
  );

  failProfile = false;
  await alert.getByRole("button", { name: "Try again" }).click();

  await expect(alert).toBeHidden();
  await expect(itinerary(page)).toContainText("7 days · 163.6 km", { timeout: 20_000 });
});

test("a saved plan lets the user copy its link and download GPX files", async ({ page }) => {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await openPlanner(page);
  await saveCurrentPlan(page);

  await page.getByRole("button", { name: "Copy link" }).click();
  await expect(page.getByRole("button", { name: "Link copied" })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(page.url());

  const exportsSection = page.getByRole("region", { name: "Take it with you" });
  await expect(exportsSection).toBeVisible({ timeout: 20_000 });
  await openFold(page, "Download GPX or print");

  const oneTrackDownload = page.waitForEvent("download");
  await exportsSection.getByRole("button", { name: "GPX: one track, nights as waypoints" }).click();
  const oneTrack = await oneTrackDownload;
  expect(oneTrack.suggestedFilename()).toBe("south-downs-way-trip.gpx");
  const oneTrackGpx = await readFile(await oneTrack.path(), "utf8");
  expect(oneTrackGpx.match(/<trk>/g)).toHaveLength(1);
  expect(oneTrackGpx.match(/<wpt /g)).toHaveLength(6);
  expect(oneTrackGpx).toContain("© OpenStreetMap contributors, available under the Open Database License (ODbL) 1.0");

  const perDayDownload = page.waitForEvent("download");
  await exportsSection.getByRole("button", { name: "GPX: a track for each day" }).click();
  const perDay = await perDayDownload;
  expect(perDay.suggestedFilename()).toBe("south-downs-way-trip-by-day.gpx");
  expect((await readFile(await perDay.path(), "utf8")).match(/<trk>/g)).toHaveLength(7);
});

test("a saved plan lists every day's stretch and distance even if the route's profile can't load", async ({ page }) => {
  await openPlanner(page);
  await saveCurrentPlan(page);
  await expect(day(page, 1)).toContainText(/23\.4 km · ↑ \d/, { timeout: 20_000 });
  await page.route("**/api/routes/*/profile", (route) => route.abort());

  await page.reload();

  for (const dayNumber of [1, 2, 3, 4, 5, 6, 7]) {
    // oxlint-disable-next-line no-await-in-loop -- each day in turn
    await expect(day(page, dayNumber)).toContainText(/\d+\.\d km to \d+\.\d km along the route/);
  }
  await expect(day(page, 1)).toContainText("23.4 km · ↑ … · ↓ … · about …");
  await expect(page.getByRole("alert")).toContainText(
    "Couldn't load the elevation profile, climbing stats or GPX export.",
  );
});

test("saving a plan shares a summary of each night's starred options, and its owner can go on editing it", async ({
  page,
}) => {
  // Opening every day, in the planner and again in the editor, as someone checking the plan would.
  test.setTimeout(60_000);
  await openPlanner(page);
  await openDays(page, 2, 3);
  await day(page, 3).getByLabel("Rest day after this night").check();
  const secondDayDistance = day(page, 2).getByRole("spinbutton", { name: "km today" });
  await secondDayDistance.fill("18.3");
  await secondDayDistance.press("Enter");
  await expect(day(page, 2)).toContainText("Day 2 · 18.3 km");
  await openFold(page, "Places near each night");
  await settings(page).getByRole("button", { name: "Campsites" }).click();
  await openEveryDay(page);
  const starButtons = itinerary(page).getByRole("button", { name: /^Star / });
  await expect(starButtons.first()).toBeVisible({ timeout: 20_000 });
  const starLabel = (await starButtons.first().getAttribute("aria-label"))!;
  const starredName = starLabel.replace(/^Star /, "");
  await starButtons.first().click();

  await saveCurrentPlan(page);

  await expect(page.getByRole("heading", { level: 2, name: "8-day trip on the South Downs Way" })).toBeVisible();
  await expect(day(page, 2)).toContainText("18.3 km ·");
  await expect(day(page, 4)).toContainText("Day 4: rest day");
  await expect(itinerary(page).getByRole("list", { name: /^Options for night \d$/ })).toContainText(starredName);
  await expect(map(page)).toHaveAttribute("data-trip-nights", "6", { timeout: 20_000 });
  await expect(page.getByRole("region", { name: "Take it with you" })).toBeVisible();

  await page.getByRole("link", { name: "Edit plan" }).click();

  await expect(page).toHaveURL(/\/plans\/[A-Za-z0-9_-]{22}\/edit$/);
  await expect(itinerary(page)).toContainText("8 days · including 1 rest day", { timeout: 20_000 });
  await openEveryDay(page);
  await expect(day(page, 2).getByRole("spinbutton", { name: "km today" })).toHaveValue("18.3");
  await expect(itinerary(page).getByRole("button", { name: starLabel, exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});
