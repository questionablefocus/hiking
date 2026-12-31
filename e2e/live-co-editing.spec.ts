import { expect, type Page, test } from "@playwright/test";

import { openPlannerSignedIn, signInAsNewAccount } from "./support/accounts.ts";
import { openFold } from "./support/planner.ts";

function daysField(page: Page) {
  return page.getByRole("region", { name: "Trip settings" }).getByRole("spinbutton", { name: "Days" });
}

function heading(page: Page, days: number) {
  return page.getByRole("heading", { level: 2, name: `${days}-day trip on the South Downs Way` });
}

/** The owner saves a plan and invites a friend, who joins: both then have the plan's editor open. */
async function twoEditorsOnASharedPlan(owner: Page, friend: Page) {
  await openPlannerSignedIn(owner);
  await owner.getByRole("button", { name: "Save and share this plan" }).click();
  await expect(owner).toHaveURL(/\/plans\/[A-Za-z0-9_-]{22}$/, { timeout: 30_000 });
  const planPath = new URL(owner.url()).pathname;
  const sharing = owner.getByRole("region", { name: "Invite people to edit" });
  await openFold(owner, "Invite people to edit");
  await sharing.getByRole("button", { name: "Make an invite link" }).click();
  const inviteUrl = await sharing.getByLabel("Invite link").inputValue();

  await signInAsNewAccount(friend);
  await friend.goto(inviteUrl);
  await expect(friend.getByRole("heading", { name: "Someone invited you to plan with them" })).toBeVisible();
  await friend.getByRole("button", { name: "Join and edit" }).click();
  await expect(friend).toHaveURL(new RegExp(`${planPath}/edit$`));
  await owner.goto(`${planPath}/edit`);
  return planPath;
}

test("two people on a shared plan see each other there, and each other's changes as they make them", async ({
  page: owner,
  browser,
}) => {
  // Two people signing in and opening the planner, as well as the live editing itself.
  test.setTimeout(90_000);
  const friend = await (await browser.newContext()).newPage();
  const planPath = await twoEditorsOnASharedPlan(owner, friend);

  await expect(owner.getByText("Someone is here too: you see each other's changes as you make them.")).toBeVisible({
    timeout: 20_000,
  });
  await expect(friend.getByText(/is here too: you see each other's changes as you make them\./)).toBeVisible();

  await daysField(friend).fill("9");
  await daysField(friend).press("Enter");
  await expect(heading(owner, 9)).toBeVisible();

  await daysField(owner).fill("6");
  await daysField(owner).press("Enter");
  await expect(heading(friend, 6)).toBeVisible();

  await friend.getByRole("button", { name: "Done" }).click();
  await expect(friend).toHaveURL(new RegExp(`${planPath}$`));
  await expect(heading(friend, 6)).toBeVisible();
  await expect(owner.getByText("No one else is here just now.")).toBeVisible();
});
