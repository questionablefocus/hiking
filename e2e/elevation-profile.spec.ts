import { expect, type Locator, type Page, test } from "@playwright/test";

const PROFILE_LABEL = /^Elevation profile, /;

async function openRoutePage(page: Page, slug: string) {
  await page.goto(`/routes/${slug}`);
  await expect(page.getByTestId("map")).toHaveAttribute("data-route-lines", "1", { timeout: 20_000 });
  await expect(page.getByRole("slider", { name: PROFILE_LABEL })).toBeVisible();
}

/** Points at the profile a share of the way along, with a mouse on desktop and a finger on mobile. */
async function pointAtProfile(page: Page, share: number, isMobile: boolean) {
  const profile = page.getByRole("slider", { name: PROFILE_LABEL });
  await profile.scrollIntoViewIfNeeded();
  const box = await profile.boundingBox();
  if (!box) throw new Error("The elevation profile isn't on screen");
  const position = { x: box.width * share, y: box.height / 2 };
  if (isMobile) await profile.tap({ position });
  else await profile.hover({ position });
}

/** Where the map's highlight marker is, in pixels from the map's top left corner. */
async function mapMarkerPixel(map: Locator): Promise<{ x: number; y: number }> {
  await expect(map).toHaveAttribute("data-highlight-pixel", /^\d+,\d+$/);
  const [x, y] = (await map.getAttribute("data-highlight-pixel"))!.split(",").map(Number);
  return { x, y };
}

function readout(page: Page) {
  return page.getByTestId("elevation-profile-readout");
}

test("the route page shows the elevation profile with the Copernicus credit", async ({ page }) => {
  await openRoutePage(page, "south-downs-way");

  const section = page.getByRole("region", { name: "Elevation profile" });
  await expect(section.getByRole("slider", { name: "Elevation profile, 0 m to 246 m over 163.6 km" })).toBeVisible();
  await expect(section).toContainText("Elevation produced using Copernicus WorldDEM-30");
});

test("pointing at the profile moves the marker on the map", async ({ page, isMobile }) => {
  await openRoutePage(page, "south-downs-way");
  const map = page.getByTestId("map");

  await pointAtProfile(page, 0.2, isMobile);
  await expect(readout(page)).toContainText(/^3\d\.\d km along: \d+ m$/);
  const westernPoint = await mapMarkerPixel(map);

  await pointAtProfile(page, 0.8, isMobile);
  await expect(readout(page)).toContainText(/^1[23]\d\.\d km along: \d+ m$/);
  await expect(map).not.toHaveAttribute("data-highlight-pixel", `${westernPoint.x},${westernPoint.y}`);
  const easternPoint = await mapMarkerPixel(map);

  // The South Downs Way runs from Winchester in the west to Eastbourne in the east.
  expect(easternPoint.x).toBeGreaterThan(westernPoint.x + 100);
});

test("pointing at the route on the map marks that point on the profile", async ({ page, isMobile }) => {
  await openRoutePage(page, "south-downs-way");
  const map = page.getByTestId("map");
  await pointAtProfile(page, 0.5, isMobile);
  const halfWay = await mapMarkerPixel(map);
  await page.getByRole("slider", { name: PROFILE_LABEL }).press("Escape");
  await expect(readout(page)).toContainText("Point at the profile");

  const mapBox = (await map.boundingBox())!;
  if (isMobile) await page.touchscreen.tap(mapBox.x + halfWay.x, mapBox.y + halfWay.y);
  else await page.mouse.move(mapBox.x + halfWay.x, mapBox.y + halfWay.y);

  await expect(readout(page)).toContainText(/^(7\d|8\d)\.\d km along/);
  await expect(page.getByTestId("elevation-profile-highlight")).toBeVisible();
});

test("the arrow keys move along the profile", async ({ page }) => {
  await openRoutePage(page, "south-downs-way");
  const profile = page.getByRole("slider", { name: PROFILE_LABEL });

  await profile.focus();
  await profile.press("ArrowRight");
  await profile.press("ArrowRight");

  await expect(readout(page)).toContainText(/^1\.\d km along/);
  await expect(page.getByTestId("map")).toHaveAttribute("data-highlight-pixel", /^\d+,\d+$/);
});
