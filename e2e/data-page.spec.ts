import { expect, test } from "@playwright/test";

test("the data sources and licences page is one click from the map", async ({ page }) => {
  await page.goto("/");

  await page.getByRole("link", { name: "Data sources and licences" }).click();

  await expect(page).toHaveURL(/\/data$/);
  await expect(page.getByRole("heading", { name: "Data sources and licences" })).toBeVisible();
  await expect(page.getByRole("link", { name: "hiking@questionablefocus.com" })).toHaveAttribute(
    "href",
    "mailto:hiking@questionablefocus.com",
  );
});
