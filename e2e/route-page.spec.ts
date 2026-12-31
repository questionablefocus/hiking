import { readFile } from "node:fs/promises";

import { map } from "./support/map.ts";
import { openFold } from "./support/route-page.ts";
import { chooseDistanceUnits } from "./support/settings.ts";
import { expect, type Page, test } from "./support/test.ts";

function routeStats(page: Page) {
  return page.getByRole("region", { name: "Route stats" });
}

test("searching for a route and opening it shows its stats and its line on the map", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("searchbox", { name: "Search routes by name" }).fill("hadrian");
  await page
    .getByRole("list", { name: "Routes" })
    .getByRole("link", { name: /Hadrian's Wall Path/ })
    .click();

  await expect(page).toHaveURL(/\/routes\/hadrians-wall-path$/);
  await expect(page.getByRole("heading", { level: 2, name: "Hadrian's Wall Path" })).toBeVisible();
  await expect(routeStats(page)).toContainText("138.1 km");
  await expect(routeStats(page)).toContainText("2,009 m");
  await expect(map(page)).toHaveAttribute("data-route-lines", "1", { timeout: 20_000 });
});

test("a multi-day route shows its recommended days, and distances and heights follow the chosen units", async ({
  page,
}) => {
  await page.goto("/routes/south-downs-way");
  await expect(routeStats(page)).toContainText(/Days\s*7/);
  const moreStats = page.getByLabel("More route stats");
  await expect(moreStats).toBeHidden();
  await openFold(page, "More about the route");
  await expect(moreStats).toContainText("7 days, about 23.4 km a day");
  await expect(moreStats).toContainText("about 36 h");

  await chooseDistanceUnits(page, "Miles");
  await page.goto("/routes/south-downs-way");

  await expect(routeStats(page)).toContainText("101.6 mi");
  await expect(routeStats(page)).toContainText("12,890 ft");
  await openFold(page, "More about the route");
  await expect(moreStats).toContainText("about 14.5 mi a day");
});

test("downloads the route as GPX, with the licence notices", async ({ page }) => {
  await page.goto("/routes/south-downs-way");

  const downloadStarted = page.waitForEvent("download");
  await page.getByRole("link", { name: "Download GPX" }).click();
  const download = await downloadStarted;

  expect(download.suggestedFilename()).toBe("south-downs-way.gpx");
  const gpx = await readFile(await download.path(), "utf8");
  expect(gpx).toContain("<name>South Downs Way</name>");
  expect(gpx).toContain("© OpenStreetMap contributors, available under the Open Database License (ODbL) 1.0");
  expect(gpx).toContain("Elevation produced using Copernicus WorldDEM-30");
});

test("a route's page lists its stages, and a stage's page links back to the route", async ({ page }) => {
  await page.goto("/routes/west-highland-way");
  await openFold(page, "Stages");

  const stages = page.getByRole("list", { name: "Stages" });
  await expect(stages.getByRole("link")).toHaveCount(8);
  await stages.getByRole("link", { name: /Milngavie to Drymen/ }).click();

  await expect(page).toHaveURL(/\/routes\/west-highland-way-milngavie-to-drymen$/);
  await expect(page.getByText("Part of West Highland Way")).toBeVisible();
  await page.getByRole("link", { name: "West Highland Way", exact: true }).click();
  await expect(page.getByRole("heading", { level: 2, name: "West Highland Way" })).toBeVisible();
});

test("the surface is broken down by share of the route's length, and unrecorded difficulty is left out", async ({
  page,
}) => {
  await page.goto("/routes/hadrians-wall-path");
  await openFold(page, "Difficulty and surface");

  const surface = page.getByRole("region", { name: "Surface" });
  await expect(surface.getByRole("listitem")).toHaveText([
    /Asphalt\s*28%/,
    /Grass\s*27%/,
    /Not recorded\s*26%/,
    /Dirt\s*8%/,
    /Paving stones\s*3%/,
    /Ground\s*3%/,
    /Other\s*5%/,
  ]);
  await expect(page.getByRole("region", { name: "Difficulty" })).toHaveCount(0);
});

test("the folded sections open and close from the keyboard", async ({ page }) => {
  await page.goto("/routes/west-highland-way");
  const stages = page.getByRole("list", { name: "Stages" });
  await expect(stages).toBeHidden();

  await page
    .locator("summary")
    .filter({ hasText: /^Stages/ })
    .focus();
  await page.keyboard.press("Enter");
  await expect(stages).toBeVisible();
  await page.keyboard.press("Enter");

  await expect(stages).toBeHidden();
});

test("a day walk's one next step is its GPX download; a multi-day route's is planning a trip", async ({ page }) => {
  await page.goto("/routes/west-highland-way-milngavie-to-drymen");
  await expect(page.getByRole("link", { name: "Download GPX" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Plan a trip" })).toHaveCount(0);

  await page.goto("/routes/south-downs-way");
  await page.getByRole("link", { name: "Plan a trip" }).click();

  await expect(page).toHaveURL(/\/routes\/south-downs-way\/plan$/);
});

test("printing a route page prints what's in its folds", async ({ page }) => {
  await page.goto("/routes/west-highland-way");
  const stages = page.getByRole("list", { name: "Stages" });
  await expect(stages).toBeHidden();

  await page.emulateMedia({ media: "print" });
  await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
  await expect(stages).toBeVisible();
  await expect(page.getByLabel("More route stats")).toBeVisible();

  await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
  await page.emulateMedia({ media: "screen" });
  await expect(stages).toBeHidden();
});

test("moving to another route starts with its folds closed", async ({ page }) => {
  await page.goto("/routes/west-highland-way");
  await openFold(page, "Stages");
  await openFold(page, "More about the route");

  await page
    .getByRole("list", { name: "Stages" })
    .getByRole("link", { name: /Milngavie to Drymen/ })
    .click();

  await expect(page.getByText("Part of West Highland Way")).toBeVisible();
  await expect(page.getByLabel("More route stats")).toBeHidden();
});
