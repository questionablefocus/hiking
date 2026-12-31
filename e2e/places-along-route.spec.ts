import { boundingBoxOf, map, routePanel, zoomInMap } from "./support/map.ts";
import { haveChosenPlaces, placesSection } from "./support/places.ts";
import { openFold } from "./support/route-page.ts";
import { placesSettings } from "./support/settings.ts";
import { expect, type Page, test } from "./support/test.ts";

function placesList(page: Page) {
  return page.getByRole("list", { name: "Places along the route" });
}

/** How many places the section says it found. */
async function placesFound(page: Page): Promise<number> {
  const summary = placesSection(page).locator("output");
  await expect(summary).toHaveText(/^\d+ places? within/);
  return Number((await summary.textContent())!.match(/^\d+/)![0]);
}

/** Opens the South Downs Way having chosen places to stay with rooms or pitches: hostels, campsites, hotels. */
async function openSouthDownsWay(page: Page, alsoChosen: string[] = []) {
  await haveChosenPlaces(page, ["hostel", "campsite", "hotel", ...alsoChosen]);
  await page.goto("/routes/south-downs-way");
  await expect(placesList(page)).toBeVisible({ timeout: 20_000 });
}

/** Lists every place found, not just the first 10. */
async function showAllPlaces(page: Page) {
  await placesSection(page)
    .getByRole("button", { name: /^Show all/ })
    .click();
}

/** Places of the kinds the search asked for, as the API was asked: `?radius=…&categories=…`. */
function recordPlacesRequests(page: Page): string[] {
  const placesRequests: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/places?")) placesRequests.push(new URL(request.url()).search);
  });
  return placesRequests;
}

test("a route opens with just the route: no places are shown or looked up until some are chosen in settings", async ({
  page,
}) => {
  const placesRequests = recordPlacesRequests(page);
  await page.goto("/routes/south-downs-way");
  await expect(map(page)).toHaveAttribute("data-route-lines", "1", { timeout: 20_000 });

  await expect(placesSection(page)).toContainText("No places shown. Choose places to stay and stops in settings");
  await expect(placesSection(page).getByRole("button")).toHaveCount(0);
  await expect(placesList(page)).toBeHidden();
  await expect(map(page)).toHaveAttribute("data-places", "0");
  expect(placesRequests).toEqual([]);
});

test("each kind of place chosen is looked up once, on its own, and kinds the route can't have aren't", async ({
  page,
}) => {
  const placesRequests = recordPlacesRequests(page);
  await haveChosenPlaces(page, ["hostel", "shelter", "campsite"]);

  await page.goto("/routes/south-downs-way");

  await expect(placesSection(page)).toContainText("Campsites, Hostels and albergues · within 2 km");
  await showAllPlaces(page);
  await expect(placesList(page)).toContainText("YHA Truleigh Hill", { timeout: 20_000 });
  expect(placesRequests.toSorted()).toEqual(["?radius=2000&categories=campsite", "?radius=2000&categories=hostel"]);
});

test("the South Downs Way lists places to stay in the order you reach them, including YHA Truleigh Hill", async ({
  page,
}) => {
  await openSouthDownsWay(page);
  await showAllPlaces(page);

  const truleighHill = placesList(page).getByRole("listitem").filter({ hasText: "YHA Truleigh Hill" }).first();
  await expect(truleighHill).toContainText("Hostel or albergue · 30 m off the route");
  await expect(truleighHill.getByRole("link", { name: "Website" })).toHaveAttribute(
    "href",
    "https://www.yha.org.uk/hostel/yha-truleigh-hill",
  );
  const kmMarks = (await placesList(page).getByRole("listitem").getByRole("button").allTextContents()).map((text) => {
    const match = text.trim().match(/^km (\d+(?:\.\d+)?)/);
    if (!match) throw new Error(`Expected km mark at start of place button text: ${text}`);
    return Number(match[1]);
  });
  expect(kmMarks.length).toBeGreaterThan(0);
  expect(kmMarks).toEqual(kmMarks.toSorted((a, b) => a - b));
  await expect(map(page)).not.toHaveAttribute("data-places", "0", { timeout: 20_000 });
});

test("places without a website link to OpenStreetMap instead", async ({ page }) => {
  await openSouthDownsWay(page);

  const linkToOsm = placesList(page).getByRole("link", { name: "View on OpenStreetMap" }).first();
  await expect(linkToOsm).toHaveAttribute("href", /^https:\/\/www\.openstreetmap\.org\/(node|way|relation)\/\d+$/);
});

test("useful stops are listed alongside places to stay", async ({ page }) => {
  await openSouthDownsWay(page, ["pub", "water"]);

  await expect(placesSection(page)).toContainText("Campsites, Hostels and albergues, Hotels, Water, Pubs");
  await showAllPlaces(page);
  await expect(placesList(page)).toContainText("Pub ·");
  await expect(placesList(page)).toContainText("Drinking water ·");
});

test("a place with no name is called by its kind and where it is along the route, not by its kind alone", async ({
  page,
}) => {
  await haveChosenPlaces(page, ["water"]);
  await page.goto("/routes/south-downs-way");

  await expect(
    placesList(page)
      .getByText(/^Water point at km \d+\.\d$/)
      .first(),
  ).toBeVisible({ timeout: 20_000 });
  await expect(placesList(page).getByText(/^Drinking water$/)).toHaveCount(0);
});

test("a kind of place switched off in settings, reached from the route page, is no longer shown there", async ({
  page,
}) => {
  await openSouthDownsWay(page);
  await showAllPlaces(page);
  await expect(placesList(page)).toContainText("Hotel ·");

  await placesSection(page).getByRole("link", { name: "Change the places shown" }).click();
  const hotels = placesSettings(page).getByRole("button", { name: "Hotels", exact: true });
  await expect(hotels).toHaveAttribute("aria-pressed", "true");
  await hotels.click();
  await expect(hotels).toHaveAttribute("aria-pressed", "false");
  await page.getByRole("link", { name: "← Back" }).click();

  await expect(placesSection(page)).toContainText("Campsites, Hostels and albergues · within 2 km");
  await expect(placesList(page)).toBeVisible();
  await expect(placesList(page)).not.toContainText("Hotel ·");
});

test("switching off the last active place category clears map markers and hides the list", async ({ page }) => {
  await haveChosenPlaces(page, ["hostel"]);
  await page.goto("/routes/south-downs-way");
  await expect(placesList(page)).toBeVisible({ timeout: 20_000 });
  await expect(map(page)).not.toHaveAttribute("data-places", "0", { timeout: 20_000 });

  await placesSection(page).getByRole("link", { name: "Change the places shown" }).click();
  const hostels = placesSettings(page).getByRole("button", { name: "Hostels and albergues", exact: true });
  await expect(hostels).toHaveAttribute("aria-pressed", "true");
  await hostels.click();
  await expect(hostels).toHaveAttribute("aria-pressed", "false");
  await page.getByRole("link", { name: "← Back" }).click();

  await expect(placesSection(page)).toContainText("No places shown. Choose places to stay and stops in settings");
  await expect(placesList(page)).toBeHidden();
  await expect(map(page)).toHaveAttribute("data-places", "0");
});

test("the list starts with the first 10 places, and shows them all on request", async ({ page }) => {
  await openSouthDownsWay(page);
  const found = await placesFound(page);
  expect(found).toBeGreaterThan(10);
  await expect(placesList(page).getByRole("listitem")).toHaveCount(10);

  await page.getByRole("button", { name: `Show all (${found})` }).click();

  await expect(placesList(page).getByRole("listitem")).toHaveCount(found);
});

test("a wider distance from the route, chosen in settings, finds more places", async ({ page }) => {
  await openSouthDownsWay(page);
  const within2km = await placesFound(page);

  await haveChosenPlaces(page, ["hostel", "campsite", "hotel"], 5000);
  await page.reload();

  await expect(placesSection(page).locator("output")).toContainText("within 5 km", { timeout: 20_000 });
  await expect.poll(() => placesFound(page)).toBeGreaterThan(within2km);
});

test("choosing a place in the list marks it on the map", async ({ page }) => {
  await openSouthDownsWay(page);
  const mapElement = map(page);
  await expect(mapElement).not.toHaveAttribute("data-places", "0", { timeout: 20_000 });
  await showAllPlaces(page);

  const truleighHillButton = placesList(page).getByRole("button", { name: /YHA Truleigh Hill.*Hostel/ });
  await truleighHillButton.click();

  await expect(truleighHillButton).toHaveAttribute("aria-pressed", "true");
  await expect(mapElement).toHaveAttribute("data-selected-place-pixel", /^\d+,\d+$/);
});

test("clicking or tapping a place marker on the map selects it in the places list", async ({ page, isMobile }) => {
  await haveChosenPlaces(page, ["hostel"]);
  await page.goto("/routes/south-downs-way");
  const mapElement = map(page);
  await expect(placesList(page)).toBeVisible({ timeout: 20_000 });
  await expect(mapElement).not.toHaveAttribute("data-places", "0", { timeout: 20_000 });

  const truleighHill = placesList(page).getByRole("button", { name: /YHA Truleigh Hill/ });
  const anotherHostel = placesList(page).getByRole("button").filter({ hasNotText: "YHA Truleigh Hill" }).first();

  await truleighHill.click();
  await expect(truleighHill).toHaveAttribute("aria-pressed", "true");
  await expect(mapElement).toHaveAttribute("data-selected-place-pixel", /^\d+,\d+$/);

  const panelBox = await boundingBoxOf(routePanel(page));
  const mapBox = await boundingBoxOf(mapElement);
  const uncoveredHeight = Math.min(mapBox.height, panelBox.y > mapBox.y ? panelBox.y - mapBox.y : mapBox.height);
  await expect
    .poll(async () => {
      const [x, y] = ((await mapElement.getAttribute("data-selected-place-pixel")) ?? "").split(",").map(Number);
      return x > 0 && x < mapBox.width && y > 0 && y < uncoveredHeight;
    })
    .toBe(true);
  const [targetX, targetY] = (await mapElement.getAttribute("data-selected-place-pixel"))!.split(",").map(Number);

  // Select another hostel so Truleigh Hill is deselected while its marker stays at the same pixel on screen.
  await anotherHostel.click();
  await expect(anotherHostel).toHaveAttribute("aria-pressed", "true");
  await expect(truleighHill).toHaveAttribute("aria-pressed", "false");
  await expect(mapElement).not.toHaveAttribute("data-selected-place-pixel", `${targetX},${targetY}`);

  if (isMobile) await page.touchscreen.tap(mapBox.x + targetX, mapBox.y + targetY);
  else await page.mouse.click(mapBox.x + targetX, mapBox.y + targetY);

  await expect(truleighHill).toHaveAttribute("aria-pressed", "true");
  await expect(anotherHostel).toHaveAttribute("aria-pressed", "false");
});

test("a place chosen in the list is brought into the part of the map the panel doesn't cover", async ({ page }) => {
  await openSouthDownsWay(page);
  const mapElement = map(page);
  await expect(mapElement).not.toHaveAttribute("data-places", "0", { timeout: 20_000 });
  await zoomInMap(page, 3);

  await showAllPlaces(page);
  await placesList(page).getByRole("button").last().click();

  const panelBox = await boundingBoxOf(routePanel(page));
  const mapBox = await boundingBoxOf(mapElement);
  const uncoveredHeight = Math.min(mapBox.height, panelBox.y > mapBox.y ? panelBox.y - mapBox.y : mapBox.height);
  await expect
    .poll(async () => {
      const [x, y] = ((await mapElement.getAttribute("data-selected-place-pixel")) ?? "").split(",").map(Number);
      return x > 0 && x < mapBox.width && y > 0 && y < uncoveredHeight;
    })
    .toBe(true);
});

test("moving to a stage never shows the route's places while the stage's load", async ({ page }) => {
  await haveChosenPlaces(page, ["campsite", "hotel"]);
  await page.goto("/routes/west-highland-way");
  await expect(placesList(page)).toBeVisible({ timeout: 20_000 });

  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/routes/west-highland-way-milngavie-to-drymen/places?*", async (route) => {
    await gate;
    await route.fallback();
  });

  try {
    await openFold(page, "Stages");
    await page
      .getByRole("list", { name: "Stages" })
      .getByRole("link", { name: /Milngavie to Drymen/ })
      .click();

    await expect(page.getByText("Part of West Highland Way")).toBeVisible();
    await expect(placesSection(page).locator("output")).toHaveText("Finding places along the route…");
    await expect(placesList(page)).toBeHidden();
  } finally {
    release();
  }

  await expect(placesSection(page).locator("output")).toHaveText(/^\d+ places? within/, { timeout: 10_000 });
  await expect(placesList(page)).toBeVisible();
});

test("failing to load places shows an error with retry rather than saying nothing was found", async ({ page }) => {
  let failPlaces = true;
  await page.route("**/api/routes/south-downs-way/places?*", async (route) => {
    if (failPlaces) {
      await route.fulfill({ status: 500, body: "Internal error" });
      return;
    }
    await route.fallback();
  });

  await haveChosenPlaces(page, ["hostel"]);
  await page.goto("/routes/south-downs-way");

  const section = placesSection(page);
  await expect(section.locator("output")).toHaveText("Couldn't load places along the route. Please try again.");
  await expect(section.locator("output")).not.toContainText("Nothing within");
  const retry = section.getByRole("button", { name: "Try again" });
  await expect(retry).toBeVisible();

  failPlaces = false;
  await retry.click();

  await expect(retry).toBeHidden();
  await expect(placesList(page)).toBeVisible({ timeout: 20_000 });
  await expect(section.locator("output")).toHaveText(/^\d+ places? within/);
});

test("shops are looked up 20 km from the route, whatever distance is chosen, and listed nearest the trail first", async ({
  page,
}) => {
  const placesRequests = recordPlacesRequests(page);
  await haveChosenPlaces(page, ["shop"]);
  await page.goto("/routes/south-downs-way");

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
