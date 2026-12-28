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
  await expect(routeStats(page)).toContainText("2,013 m");
  await expect(page.getByTestId("map")).toHaveAttribute("data-route-lines", "1", { timeout: 20_000 });
});

test("the pace setting changes the walking time", async ({ page }) => {
  await page.goto("/routes/south-downs-way");
  await expect(routeStats(page)).toContainText("about 36 h");

  await page.getByText("Relaxed", { exact: true }).click();
  await expect(routeStats(page)).toContainText("about 45 h");

  await page.getByText("Fast", { exact: true }).click();
  await expect(routeStats(page)).toContainText("about 30 h");
});

test("the units toggle changes distances and heights", async ({ page }) => {
  await page.goto("/routes/south-downs-way");
  await expect(routeStats(page)).toContainText("163.6 km");

  await page.getByRole("group", { name: "Distance units" }).getByText("mi", { exact: true }).click();

  await expect(routeStats(page)).toContainText("101.6 mi");
  await expect(routeStats(page)).toContainText("13,005 ft");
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
