import { expect, type Page, test } from "./support/test.ts";

// Locally the admin is signed in by ADMIN_DEV_EMAIL from .dev.vars.example, not Cloudflare Access (see e2e/admin.spec.ts).

function uniqueTitle(testInfo: { project: { name: string } }): string {
  return `Downland walks ${testInfo.project.name} ${Date.now()}`;
}

async function addRouteToBook(page: Page, query: string, routeName: string) {
  await page.getByRole("searchbox", { name: "Add a route" }).fill(query);
  await page.getByRole("button", { name: "Search" }).click();
  await page.getByRole("button", { name: `Add ${routeName}` }).click();
  await expect(page.getByRole("list", { name: "Routes in this book" })).toContainText(routeName);
}

test("a book can be drafted, previewed, reordered, published, read on /books and deleted", async ({
  page,
}, testInfo) => {
  const title = uniqueTitle(testInfo);
  let bookAdminUrl: string | null = null;
  let deleted = false;

  try {
    await page.goto("/admin/books");
    await page.getByLabel("Title").fill(title);
    await page.getByLabel("Area").fill("Sussex");
    await page.getByRole("button", { name: "Create a draft" }).click();
    await expect(page.getByRole("heading", { name: title, level: 2 })).toBeVisible();
    bookAdminUrl = page.url();

    await addRouteToBook(page, "downs", "South Downs Way");
    await addRouteToBook(page, "cotswold", "Cotswold Way");

    const adminRoutes = page.getByRole("list", { name: "Routes in this book" });
    await expect(adminRoutes.getByRole("link")).toHaveText(["South Downs Way", "Cotswold Way"]);

    await page.getByRole("link", { name: "Preview" }).click();
    await expect(page.getByRole("note")).toContainText("Preview of a draft: only you can see it.");
    await expect(page.getByRole("list", { name: "Routes in this book" }).getByRole("link")).toHaveText([
      /South Downs Way/,
      /Cotswold Way/,
    ]);
    await page.getByRole("link", { name: "← Back to editing" }).click();
    await expect(page).toHaveURL(bookAdminUrl);

    await page.getByRole("button", { name: "Move Cotswold Way up" }).click();
    await expect(adminRoutes.getByRole("link")).toHaveText(["Cotswold Way", "South Downs Way"]);

    await page.getByRole("button", { name: "Remove Cotswold Way" }).click();
    await expect(adminRoutes.getByRole("link")).toHaveText(["South Downs Way"]);

    await page.getByLabel("Intro").fill("Chalk downland walks.\n\nStart in Winchester.");
    await page.getByLabel(/^Published/).check();
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByRole("link", { name: "Public page" })).toBeVisible();

    await page.goto("/");
    await page.getByRole("banner").getByRole("link", { name: "Route books" }).click();
    await page.getByRole("link", { name: new RegExp(title) }).click();

    await expect(page.getByRole("heading", { name: title, level: 2 })).toBeVisible();
    await expect(page.getByText("Start in Winchester.")).toBeVisible();
    const publicRoutes = page.getByRole("list", { name: "Routes in this book" });
    await expect(publicRoutes.getByRole("link")).toHaveText([/South Downs Way/]);

    const layout = await page.evaluate(() => ({
      pageWidth: document.scrollingElement?.scrollWidth ?? 0,
      viewportWidth: window.innerWidth,
    }));
    expect(layout.pageWidth, "the page is wider than the screen").toBeLessThanOrEqual(layout.viewportWidth);

    await publicRoutes.getByRole("link", { name: /South Downs Way/ }).click();
    await expect(page).toHaveURL(/\/routes\/south-downs-way$/);

    await page.goto(bookAdminUrl);
    await page.getByLabel("Yes, delete it and its list of routes. This can't be undone.").check();
    await page.getByRole("button", { name: "Delete book" }).click();
    await expect(page).toHaveURL(/\/admin\/books$/);
    deleted = true;

    await expect(page.getByRole("link", { name: title })).toHaveCount(0);
    await page.goto("/books");
    await expect(page.getByRole("link", { name: new RegExp(title) })).toHaveCount(0);
  } finally {
    if (bookAdminUrl && !deleted) {
      await page.request.post(bookAdminUrl, { form: { intent: "delete", confirm: "yes" } }).catch(() => {});
    }
  }
});
