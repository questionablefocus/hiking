import { readFile } from "node:fs/promises";

import { expect, type Page, test } from "@playwright/test";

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
  await expect(page.getByTestId("map")).toHaveAttribute("data-route-lines", "1", { timeout: 20_000 });
});

test("a multi-day route is recommended as a number of days, with the distance a day in the chosen units", async ({
  page,
}) => {
  await page.goto("/routes/south-downs-way");
  await expect(routeStats(page)).toContainText("7 days");
  await expect(routeStats(page)).toContainText("about 23.4 km a day");
  await expect(routeStats(page)).toContainText("about 36 h walking");

  await page.getByRole("group", { name: "Distance units" }).getByText("mi", { exact: true }).click();

  await expect(routeStats(page)).toContainText("about 14.5 mi a day");
});

test("the units toggle changes distances and heights", async ({ page }) => {
  await page.goto("/routes/south-downs-way");
  await expect(routeStats(page)).toContainText("163.6 km");

  await page.getByRole("group", { name: "Distance units" }).getByText("mi", { exact: true }).click();

  await expect(routeStats(page)).toContainText("101.6 mi");
  await expect(routeStats(page)).toContainText("12,890 ft");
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

  const stages = page.getByRole("list", { name: "Stages" });
  await expect(stages.getByRole("link")).toHaveCount(8);
  await stages.getByRole("link", { name: /Milngavie to Drymen/ }).click();

  await expect(page).toHaveURL(/\/routes\/west-highland-way-milngavie-to-drymen$/);
  await expect(page.getByText("A stage of West Highland Way")).toBeVisible();
  await page.getByRole("link", { name: "West Highland Way", exact: true }).click();
  await expect(page.getByRole("heading", { level: 2, name: "West Highland Way" })).toBeVisible();
});

test("the surface is broken down by share of the route's length, and unrecorded difficulty is left out", async ({
  page,
}) => {
  await page.goto("/routes/hadrians-wall-path");

  const surface = page.getByRole("region", { name: "Surface" });
  await expect(surface.getByRole("listitem")).toHaveText([
    "Asphalt28%",
    "Grass27%",
    "Not recorded26%",
    "Dirt8%",
    "Paving stones3%",
    "Ground3%",
    "Other5%",
  ]);
  await expect(page.getByRole("region", { name: "Difficulty" })).toHaveCount(0);
});
