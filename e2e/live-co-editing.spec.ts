import { openPlannerSignedIn, signInAsNewAccount } from "./support/accounts.ts";
import { openFold, saveCurrentPlan, setDays } from "./support/planner.ts";
import { expect, newTestContext, type Page, test } from "./support/test.ts";

function heading(page: Page, days: number) {
  return page.getByRole("heading", { level: 2, name: `${days}-day trip on the South Downs Way` });
}

/** The owner saves a plan and invites a friend, who joins: both then have the plan's editor open. */
async function twoEditorsOnASharedPlan(owner: Page, friend: Page) {
  await openPlannerSignedIn(owner);
  const planPath = await saveCurrentPlan(owner);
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
  const friendContext = await newTestContext(browser);
  const friend = await friendContext.newPage();
  const planPath = await twoEditorsOnASharedPlan(owner, friend);

  await expect(owner.getByText("Someone is here too: you see each other's changes as you make them.")).toBeVisible({
    timeout: 20_000,
  });
  await expect(friend.getByText(/is here too: you see each other's changes as you make them\./)).toBeVisible();

  await setDays(friend, "9");
  await expect(heading(owner, 9)).toBeVisible();

  await setDays(owner, "6");
  await expect(heading(friend, 6)).toBeVisible();

  await friend.getByRole("button", { name: "Done" }).click();
  await expect(friend).toHaveURL(new RegExp(`${planPath}$`));
  await expect(heading(friend, 6)).toBeVisible();
  await expect(owner.getByText("No one else is here just now.")).toBeVisible();
  await friendContext.close();
});
