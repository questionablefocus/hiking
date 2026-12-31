import { expect, type Page, test } from "@playwright/test";

import { signInAsNewAccount } from "./support/accounts.ts";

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

/** The one-line credits pages without a map end with, which is also the only mention of Copernicus outside /data. */
function creditsLine(page: Page) {
  return page.getByText(/Copernicus/);
}

/** On screen, map pages credit their data in the map alone: no credits line, and no Copernicus paragraph. */
async function expectNoCreditsBesideTheMap(page: Page) {
  await expect(creditsLine(page)).toBeHidden();
}

/** Opens the planner, signed in, as planning needs. */
async function openPlanner(page: Page) {
  await signInAsNewAccount(page);
  await page.goto("/routes/south-downs-way/plan");
}

for (const [pageName, open] of [
  ["home page", (page: Page) => page.goto("/")],
  ["route page", (page: Page) => page.goto("/routes/south-downs-way")],
  ["planner", openPlanner],
  ["route book", (page: Page) => page.goto(TEST_BOOK_PATH)],
] as const) {
  test(`the ${pageName} credits its data in the map's attribution, with a link to the sources`, async ({ page }) => {
    await open(page);

    await expectMapCreditsWithSourcesLink(page);
    await expectNoCreditsBesideTheMap(page);
  });
}

test("a saved plan credits its data in the map's attribution, and in the credits line when printed", async ({
  page,
}) => {
  await openPlanner(page);
  await page.getByRole("button", { name: "Save and share this plan" }).click();
  await expect(page).toHaveURL(/\/plans\/[A-Za-z0-9_-]{22}$/, { timeout: 30_000 });

  await expectMapCreditsWithSourcesLink(page);
  await expectNoCreditsBesideTheMap(page);

  await page.emulateMedia({ media: "print" });
  await expect(page.getByTestId("map")).toBeHidden();
  await expect(creditsLine(page)).toHaveText("© OpenStreetMap · Elevation: Copernicus · Sources and licences");
});

test("the sources and licences page is one click from the map", async ({ page }) => {
  await page.goto("/");

  await mapCredits(page).getByRole("link", { name: "Sources and licences" }).click();

  await expect(page).toHaveURL(/\/data$/);
  await expect(page.getByRole("heading", { name: "Data sources and licences" })).toBeVisible();
});
