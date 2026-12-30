import { expect, test } from "@playwright/test";

import { signInAs } from "./support/accounts.ts";
import { placesSection, switchOn } from "./support/places.ts";

test("the kinds of place a signed-in person switches on are on when they open another route", async ({
  page,
}, testInfo) => {
  // Someone new for each browser and run: tests running at once, or earlier runs (the local database is kept), never
  // change each other's choices.
  const email = `place-categories-${testInfo.project.name}-${Date.now()}@example.com`;
  await page.goto("/routes/south-downs-way");
  await signInAs(page, email);
  const campsites = placesSection(page).getByRole("button", { name: "Campsites", exact: true });
  await expect(campsites).toHaveAttribute("aria-pressed", "false");

  const saved = page.waitForResponse("**/api/preferences/place-categories");
  await switchOn(page, "Campsites");
  expect((await saved).status()).toBe(204);

  await page.goto("/routes/west-highland-way");
  await expect(campsites).toHaveAttribute("aria-pressed", "true");
  await expect(placesSection(page).getByRole("button", { name: "Hotels", exact: true })).toHaveAttribute(
    "aria-pressed",
    "false",
  );
});
