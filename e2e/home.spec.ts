import { expect, type Locator, type Page, test } from "@playwright/test";

type BoundingBox = NonNullable<Awaited<ReturnType<Locator["boundingBox"]>>>;

async function boundingBoxOf(locator: Locator) {
  const box = await locator.boundingBox();
  if (!box) throw new Error(`${locator} is not on screen`);
  return box;
}

async function waitForMapToLoad(page: Page) {
  await expect(page.getByTestId("map")).toHaveAttribute("data-loaded", "true", { timeout: 20_000 });
}

function overlaps(a: BoundingBox, b: BoundingBox) {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

/** The map's data credits are on screen, readable without interaction, and not hidden behind the route panel. */
async function expectMapCreditsVisibleBeside(page: Page, panel: Locator) {
  const attribution = page.locator(".maplibregl-ctrl-attrib");
  await expect(attribution.getByRole("link", { name: "OpenStreetMap" })).toBeVisible();
  await expect(attribution.getByRole("link", { name: "OpenFreeMap" })).toBeVisible();
  await expect
    .poll(async () => overlaps(await boundingBoxOf(attribution), await boundingBoxOf(panel)), {
      message: "map attribution is covered by the route panel",
    })
    .toBe(false);
  await expect(attribution).toBeInViewport({ ratio: 1 });
}

test.beforeEach(async ({ page }) => {
  await page.goto("/");
});

test("shows the app name", async ({ page }) => {
  await expect(page.getByRole("heading", { level: 1, name: "Hiking" })).toBeVisible();
});

test("renders the basemap across the page, with OpenStreetMap attribution", async ({ page }) => {
  await waitForMapToLoad(page);
  const map = page.getByTestId("map");
  await expect(map.getByRole("region", { name: "Map" })).toBeVisible();
  await expect(map.getByRole("link", { name: "OpenStreetMap" })).toBeVisible();
  expect((await boundingBoxOf(map)).height).toBeGreaterThan((page.viewportSize()?.height ?? 0) * 0.8);
});

test("remembers the chosen distance units after a reload", async ({ page }) => {
  const units = page.getByRole("group", { name: "Distance units" });
  await expect(units.getByRole("radio", { name: "Kilometres" })).toBeChecked();

  await units.getByText("mi", { exact: true }).click();
  await expect(page.getByText("Distances will be shown in miles.")).toBeVisible();

  await page.reload();
  await expect(units.getByRole("radio", { name: "Miles" })).toBeChecked();
  await waitForMapToLoad(page);
  await expect(page.locator(".maplibregl-ctrl-scale")).toHaveText(/mi|ft/);
});

test.describe("on mobile", () => {
  test.skip(({ isMobile }) => !isMobile, "mobile layout only");

  test("the route panel is a bottom sheet over the map", async ({ page }) => {
    const panel = page.getByRole("region", { name: "Route panel" });
    await expect(panel.getByRole("heading", { name: "Search routes" })).toBeVisible();
    const panelBox = await boundingBoxOf(panel);
    expect(panelBox.width).toBe(page.viewportSize()?.width);
    expect(panelBox.y).toBeGreaterThan((page.viewportSize()?.height ?? 0) / 2);
  });

  test("the map's data credits stay visible in every bottom sheet position", async ({ page }) => {
    const panel = page.getByRole("region", { name: "Route panel" });
    const handle = panel.getByRole("button", { name: /^(Expand|Collapse) panel$/ });
    await waitForMapToLoad(page);

    await test.step("collapsed", async () => {
      await expect(panel).toHaveAttribute("data-sheet-position", "peek");
      await expectMapCreditsVisibleBeside(page, panel);
    });
    await test.step("half open", async () => {
      await handle.press("Enter");
      await expect(panel).toHaveAttribute("data-sheet-position", "half");
      await expectMapCreditsVisibleBeside(page, panel);
    });
    await test.step("fully open", async () => {
      await handle.press("Enter");
      await expect(panel).toHaveAttribute("data-sheet-position", "full");
      await expectMapCreditsVisibleBeside(page, panel);
    });
  });

  test("dragging the bottom sheet's handle up expands it", async ({ page }) => {
    const panel = page.getByRole("region", { name: "Route panel" });
    const collapsedHeight = (await boundingBoxOf(panel)).height;
    const handleBox = await boundingBoxOf(panel.getByRole("button", { name: "Expand panel" }));
    const handleCentre = { x: handleBox.x + handleBox.width / 2, y: handleBox.y + handleBox.height / 2 };

    await page.mouse.move(handleCentre.x, handleCentre.y);
    await page.mouse.down();
    await page.mouse.move(handleCentre.x, handleCentre.y - 300, { steps: 10 });
    await page.mouse.up();

    await expect.poll(async () => (await boundingBoxOf(panel)).height).toBeGreaterThan(collapsedHeight + 200);
  });
});

test.describe("on desktop", () => {
  test.skip(({ isMobile }) => isMobile, "desktop layout only");

  test("the route panel is a side panel next to the map", async ({ page }) => {
    const panel = page.getByRole("region", { name: "Route panel" });
    await expect(panel.getByRole("heading", { name: "Search routes" })).toBeVisible();
    await expect(panel.getByRole("button", { name: "Expand panel" })).toBeHidden();
    const panelBox = await boundingBoxOf(panel);
    const mapBox = await boundingBoxOf(page.getByTestId("map"));
    expect(panelBox.x + panelBox.width).toBeLessThanOrEqual(mapBox.x);
    expect(panelBox.height).toBeCloseTo(mapBox.height, 0);
  });

  test("the map's data credits are visible next to the side panel", async ({ page }) => {
    await waitForMapToLoad(page);
    await expectMapCreditsVisibleBeside(page, page.getByRole("region", { name: "Route panel" }));
  });
});
