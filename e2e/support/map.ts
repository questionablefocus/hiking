import { type BrowserContext, expect, type Locator, type Page } from "@playwright/test";

/** Longer than the gap between the taps of a double tap. */
export const DOUBLE_TAP_INTERVAL_MS = 500;

export const OPENFREEMAP_STYLE_URL = "https://tiles.openfreemap.org/styles/liberty";

/**
 * Minimal valid MapLibre style standing in for OpenFreeMap's Liberty style in E2E runs: preserves OpenFreeMap's
 * attribution and provides a glyphs URL (needed by numbered overnight symbol layers) without touching the internet.
 */
const STUB_OPENFREEMAP_STYLE = {
  version: 8,
  name: "Liberty (E2E stub)",
  glyphs: "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf",
  sources: {
    openmaptiles: {
      type: "geojson",
      data: { type: "FeatureCollection", features: [] },
      attribution: '<a href="https://openfreemap.org" target="_blank">OpenFreeMap</a>',
    },
  },
  layers: [
    {
      id: "background",
      type: "background",
      paint: { "background-color": "#f5f5f4" },
    },
    // MapLibre only renders a source's attribution when at least one style layer references that source.
    {
      id: "stub-basemap",
      type: "fill",
      source: "openmaptiles",
      paint: { "fill-opacity": 0 },
    },
  ],
};

/** Intercepts OpenFreeMap style and font requests so tests never depend on the public internet. */
export async function stubOpenFreeMapBasemap(context: BrowserContext) {
  await context.route("https://tiles.openfreemap.org/**", async (route) => {
    const pathname = new URL(route.request().url()).pathname;
    if (pathname === "/styles/liberty") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        headers: { "access-control-allow-origin": "*" },
        body: JSON.stringify(STUB_OPENFREEMAP_STYLE),
      });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: "application/x-protobuf",
      headers: { "access-control-allow-origin": "*" },
      body: Buffer.alloc(0),
    });
  });
}

/** The map canvas container (the pragmatic WebGL projection hook shared across map specs). */
export function map(page: Page) {
  return page.getByTestId("map");
}

export async function waitForMapToLoad(page: Page) {
  await expect(map(page)).toHaveAttribute("data-loaded", "true", { timeout: 20_000 });
}

/** The map's attribution control, scoped inside the map container. */
export function mapCredits(page: Page) {
  return map(page).locator(".maplibregl-ctrl-attrib");
}

/** The map's scale bar control, scoped inside the map container. */
export function mapScale(page: Page) {
  return map(page).locator(".maplibregl-ctrl-scale");
}

export async function boundingBoxOf(locator: Locator) {
  const box = await locator.boundingBox();
  if (!box) throw new Error(`${locator} is not on screen`);
  return box;
}

export type BoundingBox = Awaited<ReturnType<typeof boundingBoxOf>>;

export function overlaps(a: BoundingBox, b: BoundingBox) {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

export function routePanel(page: Page) {
  return page.getByRole("region", { name: "Route panel" });
}

export function sheetHandle(page: Page) {
  return routePanel(page).getByRole("button", { name: /^(Expand|Collapse) panel$/ });
}

export type SheetState = "collapsed" | "half" | "full";

/** Checks the mobile bottom sheet's accessible handle state (name and `aria-expanded`) for a given position. */
export async function expectSheetState(page: Page, state: SheetState) {
  const handle = sheetHandle(page);
  await expect(handle).toHaveAccessibleName(state === "full" ? "Collapse panel" : "Expand panel");
  await expect(handle).toHaveAttribute("aria-expanded", state === "collapsed" ? "false" : "true");
}

/** Clicks the map's zoom-in button `steps` times, waiting for the scale bar to reflect each zoom before the next. */
export async function zoomInMap(page: Page, steps: number) {
  const zoomIn = page.getByRole("button", { name: "Zoom in" });
  const scale = mapScale(page);
  for (let step = 0; step < steps; step += 1) {
    // oxlint-disable-next-line no-await-in-loop -- each zoom step settles before the next
    const before = await scale.evaluate((element) => `${element.textContent}|${element.getAttribute("style")}`);
    // oxlint-disable-next-line no-await-in-loop -- one zoom click at a time
    await zoomIn.click();
    // oxlint-disable-next-line no-await-in-loop -- wait for this zoom step to update the scale bar
    await expect
      .poll(() => scale.evaluate((element) => `${element.textContent}|${element.getAttribute("style")}`))
      .not.toBe(before);
  }
}

/** Where on the screen the picked-out route's line is, from the map's record of it. */
export async function highlightedLineOnScreen(mapElement: Locator): Promise<{ x: number; y: number }> {
  await expect(mapElement).toHaveAttribute("data-highlighted-route-pixel", /^\d+,\d+$/);
  const [x, y] = (await mapElement.getAttribute("data-highlighted-route-pixel"))!.split(",").map(Number);
  const mapBox = await boundingBoxOf(mapElement);
  return { x: mapBox.x + x, y: mapBox.y + y };
}

export async function expectRoutePickedOut(page: Page, routeItem: Locator, slug: string) {
  await expect(map(page)).toHaveAttribute("data-highlighted-route", slug);
  await expect(routeItem).toHaveAttribute("data-highlighted", "true");
}

export async function expectNoRoutePickedOut(page: Page, routeItem: Locator) {
  await expect(map(page)).toHaveAttribute("data-highlighted-route", "");
  await expect(routeItem).toHaveAttribute("data-highlighted", "false");
}

/** Verifies hovering a route list item highlights its map line, hovering away clears it, and hovering/clicking the line opens it. */
export async function expectHoverAndClickRouteLine(
  page: Page,
  {
    routeItem,
    slug,
    awayTarget,
    expectedUrl,
  }: {
    routeItem: Locator;
    slug: string;
    awayTarget: Locator;
    expectedUrl: RegExp;
  },
) {
  await routeItem.hover();
  await expectRoutePickedOut(page, routeItem, slug);
  const lineOnScreen = await highlightedLineOnScreen(map(page));

  await awayTarget.hover();
  await expectNoRoutePickedOut(page, routeItem);

  await page.mouse.move(lineOnScreen.x, lineOnScreen.y);
  await expectRoutePickedOut(page, routeItem, slug);

  await page.mouse.click(lineOnScreen.x, lineOnScreen.y);
  await expect(page).toHaveURL(expectedUrl);
}

/** Verifies tapping a route's line picks out its list item, and a second tap opens the route page. */
export async function expectTapRouteLineTwiceToOpen(
  page: Page,
  {
    routeItem,
    slug,
    stayUrl,
    expectedUrl,
    assertItemInViewport = false,
  }: {
    routeItem: Locator;
    slug: string;
    stayUrl: RegExp;
    expectedUrl: RegExp;
    assertItemInViewport?: boolean;
  },
) {
  const link = routeItem.getByRole("link");
  await link.focus();
  const lineOnScreen = await highlightedLineOnScreen(map(page));
  await link.blur();
  await expectNoRoutePickedOut(page, routeItem);

  await page.touchscreen.tap(lineOnScreen.x, lineOnScreen.y);
  await expectRoutePickedOut(page, routeItem, slug);
  if (assertItemInViewport) await expect(routeItem).toBeInViewport();
  await expect(page).toHaveURL(stayUrl);

  // Two taps in quick succession are a double tap, which Safari doesn't turn into a second click.
  await page.waitForTimeout(DOUBLE_TAP_INTERVAL_MS);
  await page.touchscreen.tap(lineOnScreen.x, lineOnScreen.y);
  await expect(page).toHaveURL(expectedUrl);
}
