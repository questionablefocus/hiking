import { openPlannerSignedIn, signInAsNewAccount } from "./support/accounts.ts";
import { openFold, saveCurrentPlan, setDays } from "./support/planner.ts";
import { expect, newTestContext, test } from "./support/test.ts";

test("the owner invites a friend by link, they edit the plan together, and the owner can remove them", async ({
  page,
  browser,
}) => {
  // Two people signing in and opening the planner, then editing together.
  test.setTimeout(90_000);
  await openPlannerSignedIn(page);
  const planPath = await saveCurrentPlan(page);
  await expect(page.getByText("Your plan", { exact: true })).toBeVisible();

  const sharing = page.getByRole("region", { name: "Invite people to edit" });
  await expect(sharing).toContainText("No one else yet");
  await openFold(page, "Invite people to edit");
  await sharing.getByRole("button", { name: "Make an invite link" }).click();
  const inviteUrl = await sharing.getByLabel("Invite link").inputValue();
  expect(inviteUrl).toMatch(new RegExp(`${planPath}/join/[A-Za-z0-9_-]{22}$`));

  const friendContext = await newTestContext(browser);
  const friend = await friendContext.newPage();
  await signInAsNewAccount(friend);
  await friend.goto(inviteUrl);
  await expect(friend.getByRole("heading", { name: "Someone invited you to plan with them" })).toBeVisible();
  await friend.getByRole("button", { name: "Join and edit" }).click();
  await expect(friend).toHaveURL(new RegExp(`${planPath}/edit$`));

  await expect(friend.getByText("Shared with you by Someone: everyone on this plan sees your changes")).toBeVisible();
  // A plan with others on it is edited live: "Done" waits for its room to save it.
  await expect(friend.getByText(/No one else is here just now/)).toBeVisible({ timeout: 20_000 });
  await setDays(friend, "9");
  await friend.getByRole("button", { name: "Done" }).click();
  await expect(friend).toHaveURL(new RegExp(`${planPath}$`));

  await page.reload();
  await expect(page.getByRole("heading", { level: 2, name: "9-day trip on the South Downs Way" })).toBeVisible();
  await expect(sharing).toContainText("1 other person · invite link on");
  await openFold(page, "Invite people to edit");
  const people = page.getByRole("list", { name: "People on this plan" });
  await expect(people).toContainText("Someone");
  await people.getByRole("button", { name: "Remove Someone" }).click();
  await expect(people).toBeHidden();

  await friend.goto("/my-plans");
  await expect(friend.getByText("No plans shared with you yet.")).toBeVisible();
  await friendContext.close();
});
