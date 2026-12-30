import { expect, type Page, test } from "@playwright/test";

function placesSection(page: Page) {
  return page.getByRole("region", { name: "Places along the route" });
}

function placesList(page: Page) {
  return page.getByRole("list", { name: "Places along the route" });
}

/** How many places the section says it found. */
async function placesFound(page: Page): Promise<number> {
  const summary = placesSection(page).locator("output");
  await expect(summary).toHaveText(/^\d+ places? within/);
  return Number((await summary.textContent())!.match(/^\d+/)![0]);
}

/** Switches on kinds of place by their chip labels ("Hostels and albergues", "Pubs" …). */
async function switchOn(page: Page, ...chips: string[]) {
  for (const chip of chips) {
    // oxlint-disable-next-line no-await-in-loop -- each chip is a separate tap, in order
    await placesSection(page).getByRole("button", { name: chip, exact: true }).click();
  }
}

/** Opens the South Downs Way and switches on places to stay with rooms or pitches: hostels, campsites, hotels. */
async function openSouthDownsWay(page: Page) {
  await page.goto("/routes/south-downs-way");
  await switchOn(page, "Hostels and albergues", "Campsites", "Hotels");
  await expect(placesList(page)).toBeVisible({ timeout: 20_000 });
}

test("a route opens with just the route: no places are shown or looked up until a kind is switched on", async ({
  page,
}) => {
  const placesRequests: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/places?")) placesRequests.push(request.url());
  });
  await page.goto("/routes/south-downs-way");
  await expect(page.getByTestId("map")).toHaveAttribute("data-route-lines", "1", { timeout: 20_000 });

  await expect(placesSection(page).locator("output")).toHaveText(
    "Choose the kinds of place you'd like to see along the route.",
  );
  await expect(placesList(page)).toBeHidden();
  await expect(page.getByTestId("map")).toHaveAttribute("data-places", "0");
  expect(placesRequests).toEqual([]);
});

test("each kind of place is looked up once, on its own, even when switched off and on again", async ({ page }) => {
  const placesRequests: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/places?")) placesRequests.push(new URL(request.url()).search);
  });
  await page.goto("/routes/south-downs-way");

  await switchOn(page, "Hostels and albergues");
  await expect(placesList(page)).toContainText("YHA Truleigh Hill", { timeout: 20_000 });
  await switchOn(page, "Hostels and albergues");
  await expect(placesList(page)).toBeHidden();
  await switchOn(page, "Hostels and albergues");
  await expect(placesList(page)).toContainText("YHA Truleigh Hill");

  expect(placesRequests).toEqual(["?radius=2000&categories=hostel"]);
});

test("the South Downs Way lists places to stay in the order you reach them, including YHA Truleigh Hill", async ({
  page,
}) => {
  await openSouthDownsWay(page);

  const truleighHill = placesList(page).getByRole("listitem").filter({ hasText: "YHA Truleigh Hill" }).first();
  await expect(truleighHill).toContainText("Hostel or albergue · 30 m off the route");
  await expect(truleighHill.getByRole("link", { name: "Website" })).toHaveAttribute(
    "href",
    "https://www.yha.org.uk/hostel/yha-truleigh-hill",
  );
  const kmMarks = (
    await placesList(page).getByRole("listitem").locator("button > span:first-child").allTextContents()
  ).map((mark) => Number(mark.replace("km ", "")));
  expect(kmMarks).toEqual(kmMarks.toSorted((a, b) => a - b));
  await expect(page.getByTestId("map")).not.toHaveAttribute("data-places", "0", { timeout: 20_000 });
});

test("places without a website link to OpenStreetMap instead", async ({ page }) => {
  await openSouthDownsWay(page);

  const linkToOsm = placesList(page).getByRole("link", { name: "View on OpenStreetMap" }).first();
  await expect(linkToOsm).toHaveAttribute("href", /^https:\/\/www\.openstreetmap\.org\/(node|way|relation)\/\d+$/);
});

test("useful stops can be switched on alongside places to stay", async ({ page }) => {
  await openSouthDownsWay(page);
  const placesToStay = await placesFound(page);
  await expect(placesList(page)).not.toContainText("Pub ·");

  await switchOn(page, "Pubs", "Water");

  await expect.poll(() => placesFound(page)).toBeGreaterThan(placesToStay);
  await expect(placesList(page)).toContainText("Pub ·");
  await expect(placesList(page)).toContainText("Drinking water ·");
});

test("a place with no name is called by its kind and where it is along the route, not by its kind alone", async ({
  page,
}) => {
  await openSouthDownsWay(page);

  await switchOn(page, "Water");

  await expect(
    placesList(page)
      .getByText(/^Water point at km \d+\.\d$/)
      .first(),
  ).toBeVisible();
  await expect(placesList(page).getByText(/^Drinking water$/)).toHaveCount(0);
});

test("turning a kind of place off hides it", async ({ page }) => {
  await openSouthDownsWay(page);
  await expect(placesList(page)).toContainText("Hotel ·");

  await switchOn(page, "Hotels");

  await expect(placesList(page)).not.toContainText("Hotel ·");
});

test("a wider distance from the route finds more places", async ({ page }) => {
  await openSouthDownsWay(page);
  const within2km = await placesFound(page);

  await placesSection(page).getByText("5 km", { exact: true }).click();

  await expect(placesSection(page).locator("output")).toContainText("within 5 km");
  await expect.poll(() => placesFound(page)).toBeGreaterThan(within2km);
});

test("choosing a place in the list marks it on the map", async ({ page }) => {
  await openSouthDownsWay(page);
  await expect(page.getByTestId("map")).not.toHaveAttribute("data-places", "0", { timeout: 20_000 });

  await placesList(page)
    .getByRole("button", { name: /YHA Truleigh Hill.*Hostel/ })
    .click();

  await expect(page.getByTestId("map")).toHaveAttribute("data-selected-place", "osm:way:365077500");
});

test("a place chosen in the list is brought into the part of the map the panel doesn't cover", async ({ page }) => {
  await openSouthDownsWay(page);
  const map = page.getByTestId("map");
  await expect(map).not.toHaveAttribute("data-places", "0", { timeout: 20_000 });
  const zoomIn = page.getByRole("button", { name: "Zoom in" });
  await zoomIn.click();
  await zoomIn.click();
  await zoomIn.click();

  await placesList(page).getByRole("button").last().click();

  const panelBox = (await page.getByRole("region", { name: "Route panel" }).boundingBox())!;
  const mapBox = (await map.boundingBox())!;
  const uncoveredHeight = Math.min(mapBox.height, panelBox.y > mapBox.y ? panelBox.y - mapBox.y : mapBox.height);
  await expect
    .poll(async () => {
      const [x, y] = ((await map.getAttribute("data-selected-place-pixel")) ?? "").split(",").map(Number);
      return x > 0 && x < mapBox.width && y > 0 && y < uncoveredHeight;
    })
    .toBe(true);
});

test("moving to a stage never shows the route's places while the stage's load", async ({ page }) => {
  await page.goto("/routes/west-highland-way");
  await switchOn(page, "Campsites", "Hotels");
  await expect(placesList(page)).toBeVisible({ timeout: 20_000 });
  await page.route("**/api/routes/west-highland-way-milngavie-to-drymen/places?*", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await route.continue();
  });

  await page
    .getByRole("list", { name: "Stages" })
    .getByRole("link", { name: /Milngavie to Drymen/ })
    .click();

  await expect(page.getByText("Part of West Highland Way")).toBeVisible();
  await expect(placesSection(page).locator("output")).toHaveText("Finding places along the route…");
  await expect(placesList(page)).toBeHidden();
  await expect(placesSection(page).locator("output")).toHaveText(/^\d+ places? within/, { timeout: 10_000 });
});

test("shops are looked up 20 km from the route, whatever distance is chosen, and listed nearest the trail first", async ({
  page,
}) => {
  const placesRequests: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/places?")) placesRequests.push(new URL(request.url()).search);
  });
  await page.goto("/routes/south-downs-way");
  await switchOn(page, "Shops");

  const shops = page.getByRole("list", { name: "Shops and post offices" });
  await expect(shops).toBeVisible({ timeout: 20_000 });
  await expect(placesSection(page).locator("output")).toContainText("to stock up within 20 km");
  const offRoute = (await shops.getByRole("listitem").allTextContents()).map((text) => {
    const [, distance, unit] = text.match(/([\d.]+) (m|km) off the route/)!;
    return Number(distance) * (unit === "km" ? 1000 : 1);
  });
  expect(offRoute).toEqual(offRoute.toSorted((a, b) => a - b));
  expect(placesRequests).toEqual(["?radius=20000&categories=shop"]);
});
