import { expect, type Page, test } from "@playwright/test";

import { BASEMAP_ARCHIVE_KEY, PUBLIC_BASEMAP_ORIGIN } from "../app/lib/protomaps-basemap";

const PUBLIC_ARCHIVE_URL = `${PUBLIC_BASEMAP_ORIGIN}/${BASEMAP_ARCHIVE_KEY}`;

function mapCredits(page: Page) {
  return page.locator(".maplibregl-ctrl-attrib");
}

test.describe("the Protomaps basemap, chosen with ?basemap=protomaps", () => {
  test("reads our own archive straight from the public bucket and credits Protomaps and OpenStreetMap", async ({
    page,
  }) => {
    const archiveRead = page.waitForResponse((response) => response.url() === PUBLIC_ARCHIVE_URL);
    await page.goto("/?basemap=protomaps");

    expect((await archiveRead).status()).toBe(206);
    await expect(mapCredits(page).getByRole("link", { name: "Protomaps" })).toBeVisible();
    await expect(mapCredits(page).getByRole("link", { name: "OpenStreetMap" })).toBeVisible();
    await expect(mapCredits(page).getByRole("link", { name: "OpenFreeMap" })).toHaveCount(0);
  });

  test("stays chosen on the next page of the visit", async ({ page }) => {
    await page.goto("/?basemap=protomaps");
    await page.getByRole("link", { name: "South Downs Way" }).first().click();

    await expect(page).toHaveURL(/\/routes\/south-downs-way$/);
    await expect(mapCredits(page).getByRole("link", { name: "Protomaps" })).toBeVisible();
  });
});
