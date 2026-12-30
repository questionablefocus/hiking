import { expect, type Page, test } from "@playwright/test";

/** A published book of three seed routes, loaded locally by `pnpm db:seed:local`. */
const TEST_BOOK_PATH = "/books/test-three-national-trails";

function mapCredits(page: Page) {
  return page.locator(".maplibregl-ctrl-attrib");
}

/** The map's credits show "© OpenStreetMap", linked to its copyright page, and link to every source's full notice. */
async function expectMapCreditsWithSourcesLink(page: Page) {
  await expect(page.getByTestId("map")).toHaveAttribute("data-loaded", "true", { timeout: 20_000 });
  const osmCredit = mapCredits(page).getByRole("link", { name: "© OpenStreetMap" });
  await expect(osmCredit).toBeVisible();
  await expect(osmCredit).toHaveAttribute("href", "https://www.openstreetmap.org/copyright");
  await expect(mapCredits(page).getByRole("link", { name: "Sources and licences" })).toHaveAttribute("href", "/data");
}

/** Map pages credit their data in the map alone: no credits footer, and no Copernicus paragraph. */
async function expectNoCreditsBesideTheMap(page: Page) {
  await expect(page.getByRole("contentinfo", { name: "Data credits" })).toHaveCount(0);
  await expect(page.getByText("Copernicus")).toHaveCount(0);
}

for (const [pageName, path] of [
  ["home page", "/"],
  ["route page", "/routes/south-downs-way"],
  ["planner", "/routes/south-downs-way/plan"],
  ["route book", TEST_BOOK_PATH],
]) {
  test(`the ${pageName} credits its data in the map's attribution, with a link to the sources`, async ({ page }) => {
    await page.goto(path);

    await expectMapCreditsWithSourcesLink(page);
    await expectNoCreditsBesideTheMap(page);
  });
}

test("a saved plan credits its data in the map's attribution, with a link to the sources", async ({ page }) => {
  await page.goto("/routes/south-downs-way/plan");
  await page.getByRole("button", { name: "Save and share this plan" }).click();
  await expect(page).toHaveURL(/\/plans\/[A-Za-z0-9_-]{22}$/, { timeout: 30_000 });

  await expectMapCreditsWithSourcesLink(page);
  await expectNoCreditsBesideTheMap(page);
});

test("the sources and licences page is one click from the map", async ({ page }) => {
  await page.goto("/");

  await mapCredits(page).getByRole("link", { name: "Sources and licences" }).click();

  await expect(page).toHaveURL(/\/data$/);
  await expect(page.getByRole("heading", { name: "Data sources and licences" })).toBeVisible();
});
