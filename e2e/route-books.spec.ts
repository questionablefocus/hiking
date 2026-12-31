import { expect, type Page, test } from "@playwright/test";

// Locally the admin is signed in by ADMIN_DEV_EMAIL from .dev.vars, not Cloudflare Access (see e2e/admin.spec.ts).

/** A title no earlier run used: the local database keeps books between runs. */
function uniqueTitle(testInfo: { project: { name: string } }): string {
  return `Downland walks ${testInfo.project.name} ${Date.now()}`;
}

async function publishBookWithTheSouthDownsWay(page: Page, title: string) {
  await page.goto("/admin/books");
  await page.getByLabel("Title").fill(title);
  await page.getByLabel("Area").fill("Sussex");
  await page.getByRole("button", { name: "Create a draft" }).click();
  await expect(page.getByRole("heading", { name: title, level: 2 })).toBeVisible();

  await page.getByRole("searchbox", { name: "Add a route" }).fill("downs");
  await page.getByRole("button", { name: "Search" }).click();
  await page.getByRole("button", { name: "Add South Downs Way" }).click();
  await expect(page.getByRole("list", { name: "Routes in this book" })).toContainText("South Downs Way");

  await page.getByLabel("Intro").fill("Chalk downland walks.\n\nStart in Winchester.");
  await page.getByLabel(/^Published/).check();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("link", { name: "Public page" })).toBeVisible();
}

test("a book written and published in the admin can be found and read on /books", async ({ page }, testInfo) => {
  const title = uniqueTitle(testInfo);
  await publishBookWithTheSouthDownsWay(page, title);

  await page.goto("/");
  await page.getByRole("banner").getByRole("link", { name: "Route books" }).click();
  await page.getByRole("link", { name: new RegExp(title) }).click();

  await expect(page.getByRole("heading", { name: title, level: 2 })).toBeVisible();
  await expect(page.getByText("Start in Winchester.")).toBeVisible();
  const routes = page.getByRole("list", { name: "Routes in this book" });
  await expect(routes.getByRole("link")).toHaveText([/South Downs Way/]);

  const layout = await page.evaluate(() => ({
    pageWidth: document.scrollingElement?.scrollWidth ?? 0,
    viewportWidth: window.innerWidth,
  }));
  expect(layout.pageWidth, "the page is wider than the screen").toBeLessThanOrEqual(layout.viewportWidth);

  await routes.getByRole("link", { name: /South Downs Way/ }).click();
  await expect(page).toHaveURL(/\/routes\/south-downs-way$/);
});
