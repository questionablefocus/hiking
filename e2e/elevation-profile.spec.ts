import { boundingBoxOf, map } from "./support/map.ts";
import { expect, type Locator, type Page, test } from "./support/test.ts";

const PROFILE_LABEL = /^Elevation profile, /;

function profileSection(page: Page) {
  return page.getByRole("region", { name: "Elevation profile" });
}

function profileSlider(page: Page) {
  return profileSection(page).getByRole("slider", { name: PROFILE_LABEL });
}

async function openRoutePage(page: Page, slug: string) {
  await page.goto(`/routes/${slug}`);
  await expect(map(page)).toHaveAttribute("data-route-lines", "1", { timeout: 20_000 });
  await expect(profileSlider(page)).toBeVisible();
}

/** Points at the profile a share of the way along, with a mouse on desktop and a finger on mobile. */
async function pointAtProfile(page: Page, share: number, isMobile: boolean) {
  const profile = profileSlider(page);
  await profile.scrollIntoViewIfNeeded();
  const box = await boundingBoxOf(profile);
  const position = { x: box.width * share, y: box.height / 2 };
  if (isMobile) await profile.tap({ position });
  else await profile.hover({ position });
}

/** Where the map's highlight marker is, in pixels from the map's top left corner. */
async function mapMarkerPixel(mapElement: Locator): Promise<{ x: number; y: number }> {
  await expect(mapElement).toHaveAttribute("data-highlight-pixel", /^\d+,\d+$/);
  const [x, y] = (await mapElement.getAttribute("data-highlight-pixel"))!.split(",").map(Number);
  return { x, y };
}

async function expectProfileReadout(page: Page, pattern: RegExp) {
  await expect(profileSlider(page)).toHaveAttribute("aria-valuetext", pattern);
  await expect(profileSection(page)).toContainText(pattern);
}

test("the route page shows the elevation profile", async ({ page }) => {
  await openRoutePage(page, "south-downs-way");

  await expect(
    profileSection(page).getByRole("slider", { name: "Elevation profile, 0 m to 246 m over 163.6 km" }),
  ).toBeVisible();
});

test("pointing at the profile moves the marker on the map", async ({ page, isMobile }) => {
  await openRoutePage(page, "south-downs-way");
  const mapElement = map(page);

  await pointAtProfile(page, 0.2, isMobile);
  await expectProfileReadout(page, /3\d\.\d km along: \d+ m/);
  const westernPoint = await mapMarkerPixel(mapElement);

  await pointAtProfile(page, 0.8, isMobile);
  await expectProfileReadout(page, /1[23]\d\.\d km along: \d+ m/);
  await expect(mapElement).not.toHaveAttribute("data-highlight-pixel", `${westernPoint.x},${westernPoint.y}`);
  const easternPoint = await mapMarkerPixel(mapElement);

  // The South Downs Way runs from Winchester in the west to Eastbourne in the east.
  expect(easternPoint.x).toBeGreaterThan(westernPoint.x + 100);
});

test("pointing at the route on the map marks that point on the profile", async ({ page, isMobile }) => {
  await openRoutePage(page, "south-downs-way");
  const mapElement = map(page);
  await pointAtProfile(page, 0.5, isMobile);
  const halfWay = await mapMarkerPixel(mapElement);
  await profileSlider(page).press("Escape");
  await expect(profileSlider(page)).toHaveAttribute("aria-valuetext", "No point chosen");
  await expect(profileSection(page)).toContainText("Point at the profile");

  const mapBox = await boundingBoxOf(mapElement);
  if (isMobile) await page.touchscreen.tap(mapBox.x + halfWay.x, mapBox.y + halfWay.y);
  else await page.mouse.move(mapBox.x + halfWay.x, mapBox.y + halfWay.y);

  await expectProfileReadout(page, /(7\d|8\d)\.\d km along/);
  await expect(page.getByTestId("elevation-profile-highlight")).toBeVisible();
});

test("the arrow keys move along the profile", async ({ page }) => {
  await openRoutePage(page, "south-downs-way");
  const profile = profileSlider(page);

  await profile.focus();
  await profile.press("ArrowRight");
  await profile.press("ArrowRight");

  await expectProfileReadout(page, /1\.\d km along/);
  await expect(map(page)).toHaveAttribute("data-highlight-pixel", /^\d+,\d+$/);
});

test("failing to load the elevation profile shows an error with retry, and retrying loads it", async ({ page }) => {
  let failProfile = true;
  await page.route("**/api/routes/south-downs-way/profile", async (route) => {
    if (failProfile) {
      await route.fulfill({ status: 500, body: "Internal error" });
      return;
    }
    await route.fallback();
  });

  await page.goto("/routes/south-downs-way");
  const alert = profileSection(page).getByRole("alert");
  await expect(alert).toContainText("Couldn't load the elevation profile.");

  failProfile = false;
  await alert.getByRole("button", { name: "Try again" }).click();

  await expect(alert).toBeHidden();
  await expect(profileSlider(page)).toBeVisible();
});
