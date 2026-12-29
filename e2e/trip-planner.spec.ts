import { readFile } from "node:fs/promises";

import { expect, type Page, test } from "@playwright/test";

function itinerary(page: Page) {
  return page.getByRole("region", { name: "Itinerary" });
}

function settings(page: Page) {
  return page.getByRole("region", { name: "Trip settings" });
}

function day(page: Page, dayNumber: number) {
  return itinerary(page).getByRole("listitem", { name: `Day ${dayNumber}`, exact: true });
}

async function openPlanner(page: Page) {
  await page.goto("/routes/south-downs-way/plan");
  await expect(itinerary(page)).toBeVisible({ timeout: 20_000 });
}

test("planning a trip from a route page splits the South Downs Way into 7 days with somewhere to stay each night", async ({
  page,
}) => {
  await page.goto("/routes/south-downs-way");
  await page.getByRole("link", { name: "Plan a trip" }).click();

  await expect(page).toHaveURL(/\/routes\/south-downs-way\/plan$/);
  await expect(itinerary(page)).toContainText("7 days · 163.6 km", { timeout: 20_000 });
  await expect(itinerary(page).getByText(/^Night \d$/)).toHaveText([1, 2, 3, 4, 5, 6].map((night) => `Night ${night}`));
  await expect(itinerary(page)).not.toContainText("No accommodation found nearby");
  await expect(day(page, 7)).toContainText("You've arrived.");
});

test("a different number of days re-plans the trip", async ({ page }) => {
  await openPlanner(page);

  await settings(page).getByRole("spinbutton", { name: "Days" }).fill("9");

  await expect(itinerary(page)).toContainText("9 days · 163.6 km");
});

test("walking in reverse starts at the far end", async ({ page }) => {
  await openPlanner(page);

  await settings(page).getByText("Reverse", { exact: true }).click();

  await expect(day(page, 1)).toContainText("163.6 km to");
});

test("staying somewhere else on a night moves that day's end", async ({ page }) => {
  await openPlanner(page);
  const dayWithChoices = itinerary(page)
    .getByRole("listitem")
    .filter({ has: page.getByText(/^Other places nearby/) })
    .first();
  await dayWithChoices.getByText(/^Other places nearby/).click();
  const alternative = dayWithChoices.getByRole("listitem").first();
  const alternativeName = (await alternative.locator("span > span").first().textContent())!;

  await alternative.getByRole("button", { name: "Stay here" }).click();

  await expect(dayWithChoices.locator("p.font-semibold").filter({ hasText: alternativeName }).first()).toBeVisible();
});

test("a rest day adds a day without adding distance", async ({ page }) => {
  await openPlanner(page);

  await day(page, 3).getByLabel("Rest day after this night").check();

  await expect(itinerary(page)).toContainText("8 days · including 1 rest day · 163.6 km");
  await expect(day(page, 4)).toContainText("Day 4: rest day");
});

test("a trip can start part way along, at a point chosen on the profile", async ({ page }) => {
  await openPlanner(page);
  const profile = page.getByRole("slider", { name: /^Elevation profile, / });
  const box = (await profile.boundingBox())!;
  await profile.click({ position: { x: box.width / 2, y: box.height / 2 } });

  await settings(page)
    .getByRole("button", { name: /^Start at / })
    .click();

  await expect(settings(page)).toContainText(/From 8\d\.\d km to 163\.6 km/);
  await expect(itinerary(page)).not.toContainText("· 163.6 km ·");
});

test("the map shows each day's stretch and the nights between them", async ({ page }) => {
  await openPlanner(page);

  const map = page.getByTestId("map");
  await expect(map).toHaveAttribute("data-trip-days", "7", { timeout: 20_000 });
  await expect(map).toHaveAttribute("data-trip-nights", "6");
});

test("dragging a day's end along its profile ends the day sooner and re-plans the next", async ({ page }) => {
  await openPlanner(page);
  const firstDay = day(page, 1);
  const slider = firstDay.getByRole("slider", { name: /^Move this day's end/ });
  const before = await slider.inputValue();

  await slider.focus();
  await page.keyboard.down("PageDown");
  await page.keyboard.up("PageDown");

  await expect
    .poll(async () => Number(await firstDay.getByRole("slider", { name: /^Move this day's end/ }).inputValue()))
    .toBeLessThan(Number(before) - 2000);
  const firstDayEnd = (await firstDay.locator("p").first().textContent())!.match(/to (\d+\.\d) km/)![1];
  await expect(day(page, 2)).toContainText(`${firstDayEnd} km to`);
});

test("downloads the plan as GPX, one track with the nights or a track for each day", async ({ page }) => {
  await openPlanner(page);
  const exportsSection = page.getByRole("region", { name: "Take it with you" });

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
  await expect(page.getByTestId("map")).toBeHidden();
  await expect(settings(page)).toBeHidden();
  await expect(page.getByRole("region", { name: "Take it with you" })).toBeHidden();
});

test("saving a plan shares it by link, and editing it starts a copy with the same settings", async ({ page }) => {
  await openPlanner(page);
  await day(page, 3).getByLabel("Rest day after this night").check();
  await expect(itinerary(page)).toContainText("8 days · including 1 rest day");

  await page.getByRole("button", { name: "Save and share this plan" }).click();

  await expect(page).toHaveURL(/\/plans\/[A-Za-z0-9_-]{22}$/, { timeout: 30_000 });
  await expect(page.getByRole("heading", { level: 2, name: "8-day trip on the South Downs Way" })).toBeVisible();
  await expect(day(page, 4)).toContainText("Day 4: rest day");
  await expect(page.getByTestId("map")).toHaveAttribute("data-trip-nights", "6", { timeout: 20_000 });

  await expect(page.getByRole("region", { name: "Take it with you" })).toBeVisible();

  await page.getByRole("link", { name: "Edit a copy" }).click();

  await expect(page).toHaveURL(/\/routes\/south-downs-way\/plan\?from=/);
  await expect(itinerary(page)).toContainText("8 days · including 1 rest day", { timeout: 20_000 });
});
