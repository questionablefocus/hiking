import { expect, type Page, test } from "@playwright/test";

function mapCredits(page: Page) {
  return page.locator(".maplibregl-ctrl-attrib");
}

test.describe("the Protomaps basemap, chosen with ?basemap=protomaps", () => {
  test("is drawn from our own tiles and credits Protomaps and OpenStreetMap", async ({ page }) => {
    const tileJson = page.waitForResponse((response) => new URL(response.url()).pathname === "/tiles/basemap.json");
    await page.goto("/?basemap=protomaps");

    expect((await tileJson).status()).toBe(200);
    await expect(mapCredits(page).getByRole("link", { name: "Protomaps" })).toBeVisible();
    await expect(mapCredits(page).getByRole("link", { name: "© OpenStreetMap" })).toHaveCount(1);
    await expect(mapCredits(page).getByRole("link", { name: "© OpenStreetMap" })).toBeVisible();
    await expect(mapCredits(page).getByRole("link", { name: "OpenFreeMap" })).toHaveCount(0);
  });

  test("stays chosen on the next page of the visit", async ({ page }) => {
    await page.goto("/?basemap=protomaps");
    await page.getByRole("link", { name: "South Downs Way" }).first().click();

    await expect(page).toHaveURL(/\/routes\/south-downs-way$/);
    await expect(mapCredits(page).getByRole("link", { name: "Protomaps" })).toBeVisible();
  });
});
