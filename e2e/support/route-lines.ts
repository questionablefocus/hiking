import { expect, type Locator } from "@playwright/test";

/** Longer than the gap between the taps of a double tap. */
export const DOUBLE_TAP_INTERVAL_MS = 500;

/** Where on the screen the picked-out route's line is, from the map's record of it. */
export async function highlightedLineOnScreen(mapElement: Locator): Promise<{ x: number; y: number }> {
  await expect(mapElement).toHaveAttribute("data-highlighted-route-pixel", /^\d+,\d+$/);
  const [x, y] = (await mapElement.getAttribute("data-highlighted-route-pixel"))!.split(",").map(Number);
  const mapBox = (await mapElement.boundingBox())!;
  return { x: mapBox.x + x, y: mapBox.y + y };
}
