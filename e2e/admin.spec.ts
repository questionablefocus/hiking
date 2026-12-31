import { expect, test } from "./support/test.ts";

// Locally the admin is signed in by ADMIN_DEV_EMAIL from .dev.vars (copied from .dev.vars.example), not Cloudflare
// Access. The Worker tests cover Access's tokens (test/admin-access.test.ts).
test.describe("the admin, signed in for local development", () => {
  test("says who is signed in and offers Access's sign-out", async ({ page }) => {
    await page.goto("/admin");

    await expect(page.getByText("Signed in as admin@localhost")).toBeVisible();
    await expect(page.getByRole("link", { name: "Sign out" })).toHaveAttribute("href", "/cdn-cgi/access/logout");
    await expect(page.getByRole("list", { name: "Admin tools" })).toBeVisible();
  });
});
