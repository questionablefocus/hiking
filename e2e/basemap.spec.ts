import { mapCredits, OPENFREEMAP_STYLE_URL, waitForMapToLoad } from "./support/map.ts";
import { expect, test } from "./support/test.ts";

test.describe("the default OpenFreeMap basemap", () => {
  test("requests OpenFreeMap's Liberty style and credits OpenFreeMap and OpenStreetMap", async ({ page }) => {
    const styleRequest = page.waitForRequest(OPENFREEMAP_STYLE_URL);
    await page.goto("/");

    await styleRequest;
    await waitForMapToLoad(page);
    await expect(mapCredits(page).getByRole("link", { name: "OpenFreeMap" })).toBeVisible();
    await expect(mapCredits(page).getByRole("link", { name: "© OpenStreetMap" })).toBeVisible();
    await expect(mapCredits(page).getByRole("link", { name: "Protomaps" })).toHaveCount(0);
  });
});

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
