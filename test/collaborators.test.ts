import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

import { evenDays, type TripInputs } from "~/lib/trip-plan";

import seedRoutes from "../fixtures/seed/routes/routes.json";
import { CookieJar, fetchAs, signIn, type SignedIn } from "./support/accounts";
import { textOf, textsOf } from "./support/html";
import { SITE, withSettings } from "./support/site";

const southDownsWay = seedRoutes.find((route) => route.slug === "south-downs-way")!;
const stretch = { direction: "forward" as const, fromKm: 0, toKm: southDownsWay.distance_m / 1000 };
const ANONYMOUS = new CookieJar();

function daysOf(count: number): TripInputs {
  return { ...stretch, days: evenDays(stretch, count) };
}

/** A different made-up address per save, so the rate limit on new plans never bites. */
let addressCount = 0;

/** Saves a new 5-day South Downs Way plan as the planner does, and gives its ID. */
async function savePlanAs({ jar }: SignedIn): Promise<string> {
  addressCount += 1;
  const response = await fetchAs(jar, "/api/plans", {
    method: "POST",
    headers: { "Content-Type": "application/json", "CF-Connecting-IP": `198.51.100.${addressCount}`, Origin: SITE },
    body: JSON.stringify({ turnstileToken: null, routeId: southDownsWay.id, inputs: daysOf(5), starred: [] }),
  });
  return (await response.json<{ id: string }>()).id;
}

function postTo(jar: CookieJar, path: string, form: Record<string, string> = {}): Promise<Response> {
  return fetchAs(jar, path, { method: "POST", headers: { Origin: SITE }, body: new URLSearchParams(form) });
}

async function page(jar: CookieJar, path: string) {
  const response = await fetchAs(jar, path);
  const html = await response.text();
  return { response, html, text: await textOf(html, "body") };
}

/** Turns the owner's invite link on (a new one each time), and gives its path, as the owner's page shows it. */
async function makeInviteLink(owner: SignedIn, id: string): Promise<string> {
  expect((await postTo(owner.jar, `/plans/${id}`, { intent: "invite-on" })).status).toBe(302);
  const { html } = await page(owner.jar, `/plans/${id}`);
  return html.match(new RegExp(`/plans/${id}/join/[\\w-]{22}`))![0];
}

async function joinBy(person: SignedIn, invitePath: string): Promise<Response> {
  return postTo(person.jar, invitePath);
}

async function saveChanges(jar: CookieJar, id: string, days: number): Promise<Response> {
  const row = await env.CORE_DB.prepare("SELECT updated_at FROM plans WHERE id = ?")
    .bind(id)
    .first<{ updated_at: string }>();
  return fetchAs(jar, `/api/plans/${id}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json", Origin: SITE },
    body: JSON.stringify({ inputs: daysOf(days), starred: [], basedOn: row?.updated_at }),
  });
}

/** What the plan's page says the plan is: the line under the link back to its route. */
async function label(jar: CookieJar, id: string): Promise<string> {
  return (await textsOf((await page(jar, `/plans/${id}`)).html, "article header p"))[1];
}

async function sharedWithMe(person: SignedIn): Promise<string[]> {
  return textsOf((await page(person.jar, "/my-plans")).html, "ul[aria-label='Shared with me'] li");
}

describe("inviting people to edit a plan", () => {
  it("lets whoever opens the owner's invite link sign in, join, and edit the plan with them", async () => {
    const owner = await signIn();
    const friend = await signIn({ email: "friend.joining@example.com" });
    const id = await savePlanAs(owner);
    const invitePath = await makeInviteLink(owner, id);

    const signedOut = await fetchAs(new CookieJar(), invitePath);
    expect(signedOut.headers.get("Location")).toBe(`/auth/sign-in?return_to=${encodeURIComponent(invitePath)}`);
    const invitation = await page(friend.jar, invitePath);
    expect(invitation.text).toContain("Test Person invited you to plan with them");
    expect(invitation.text).toContain("Join and edit");
    expect(invitation.text).toContain("Save a copy to My plans instead");

    const joined = await joinBy(friend, invitePath);

    expect(joined.headers.get("Location")).toBe(`/plans/${id}/edit`);
    expect((await fetchAs(friend.jar, `/plans/${id}/edit`)).status).toBe(200);
    expect((await saveChanges(friend.jar, id, 8)).status).toBe(200);
    expect(await textOf((await page(owner.jar, `/plans/${id}`)).html, "h2")).toBe("8-day trip on the South Downs Way");
    expect(await sharedWithMe(friend)).toEqual([expect.stringContaining("Shared with you by Test Person")]);
    expect((await page(friend.jar, "/my-plans")).html).not.toContain(`aria-label="My plans"`);
  });

  it("says on every plan page whose plan it is, and whether others see your changes", async () => {
    const owner = await signIn();
    const friend = await signIn({ email: "friend.labelled@example.com" });
    const stranger = await signIn({ email: "stranger.labelled@example.com" });
    const id = await savePlanAs(owner);
    await joinBy(friend, await makeInviteLink(owner, id));
    const copy = (await postTo(stranger.jar, `/plans/${id}`, { intent: "save-copy" })).headers.get("Location")!;
    const copyId = copy.split("/")[2];

    expect(await label(owner.jar, id)).toBe("Your plan");
    expect(await label(friend.jar, id)).toBe("Shared with you by Test Person: everyone on this plan sees your changes");
    expect(await label(stranger.jar, id)).toBe("Test Person's plan");
    expect(await label(ANONYMOUS, id)).toBe("Test Person's plan");
    expect(await label(stranger.jar, copyId)).toBe("Your copy of Test Person's plan");
    expect((await page(friend.jar, `/plans/${id}/edit`)).text).toContain(
      "Shared with you by Test Person: everyone on this plan sees your changes",
    );
    await withSettings({ AUTH_ISSUER: "" }, async () => {
      expect((await page(ANONYMOUS, `/plans/${id}`)).text).not.toContain("Test Person's plan");
    });
  });

  it("names people by their name from the sign-in, never their email", async () => {
    const owner = await signIn({ email: "nameless.owner@example.com" });
    const friend = await signIn({ email: "nameless.friend@example.com" });
    const id = await savePlanAs(owner);
    const invitePath = await makeInviteLink(owner, id);
    await joinBy(friend, invitePath);

    const pages = await Promise.all([
      page(ANONYMOUS, `/plans/${id}`),
      page(owner.jar, `/plans/${id}`),
      page(friend.jar, "/my-plans"),
    ]);

    expect(pages[0].text).toContain("Someone's plan");
    expect(pages[1].text).toContain("Remove Someone");
    expect(pages[2].text).toContain("Shared with you by Someone");
    // Each page shows the person signed in their own email when they have no name (the account menu), never anyone else's.
    expect(pages[0].html).not.toContain("@example.com");
    expect(pages[1].html).not.toContain("nameless.friend@example.com");
    expect(pages[2].html).not.toContain("nameless.owner@example.com");
    const stored = await env.CORE_DB.prepare(
      "SELECT owner_name, (SELECT group_concat(name) FROM plan_collaborators WHERE plan_id = plans.id) AS names FROM plans WHERE id = ?",
    )
      .bind(id)
      .first<{ owner_name: string | null; names: string | null }>();
    expect(stored).toEqual({ owner_name: null, names: null });
  });

  it("stops an old link working once the owner turns it off or makes a new one", async () => {
    const owner = await signIn({ email: "owner.relinking@example.com" });
    const late = await signIn({ email: "late.friend@example.com" });
    const id = await savePlanAs(owner);
    const firstLink = await makeInviteLink(owner, id);
    const secondLink = await makeInviteLink(owner, id);

    expect(secondLink).not.toBe(firstLink);
    expect((await page(late.jar, firstLink)).text).toContain("This invite link doesn't work any more");
    await joinBy(late, firstLink);
    expect((await saveChanges(late.jar, id, 7)).status).toBe(403);

    await postTo(owner.jar, `/plans/${id}`, { intent: "invite-off" });

    expect((await page(late.jar, secondLink)).text).toContain("This invite link doesn't work any more");
    expect((await page(owner.jar, `/plans/${id}`)).text).toContain("Make an invite link");
  });

  it("lets only the owner change who the plan is shared with", async () => {
    const owner = await signIn({ email: "owner.guarding.sharing@example.com" });
    const friend = await signIn({ email: "friend.not.inviting@example.com" });
    const stranger = await signIn({ email: "stranger.not.inviting@example.com" });
    const id = await savePlanAs(owner);
    await joinBy(friend, await makeInviteLink(owner, id));

    for (const jar of [friend.jar, stranger.jar]) {
      // oxlint-disable-next-line no-await-in-loop -- each person in turn
      expect((await postTo(jar, `/plans/${id}`, { intent: "invite-on" })).status).toBe(403);
      // oxlint-disable-next-line no-await-in-loop -- each person in turn
      expect(
        (await postTo(jar, `/plans/${id}`, { intent: "remove", person: "1", joined: new Date().toISOString() })).status,
      ).toBe(403);
    }
    expect((await page(friend.jar, `/plans/${id}`)).text).not.toContain("Invite people to edit");
  });
});

describe("leaving a plan, or being removed from it", () => {
  it("lets the owner remove someone, who can then no longer edit it, nor join again with the old link", async () => {
    const owner = await signIn({ email: "owner.removing@example.com" });
    const friend = await signIn({ email: "friend.removed@example.com" });
    const id = await savePlanAs(owner);
    const invitePath = await makeInviteLink(owner, id);
    await joinBy(friend, invitePath);
    const ownersPage = (await page(owner.jar, `/plans/${id}`)).html;
    const removeForm = {
      intent: "remove",
      person: ownersPage.match(/name="person" value="(\d+)"/)![1],
      joined: ownersPage.match(/name="joined" value="([^"]+)"/)![1],
    };

    expect((await postTo(owner.jar, `/plans/${id}`, removeForm)).status).toBe(302);

    expect((await saveChanges(friend.jar, id, 6)).status).toBe(403);
    expect(await sharedWithMe(friend)).toEqual([]);
    expect((await page(friend.jar, `/plans/${id}`)).text).toContain("Save a copy to My plans");
    expect((await page(friend.jar, invitePath)).text).toContain("This invite link doesn't work any more");
    await joinBy(friend, invitePath);
    expect((await saveChanges(friend.jar, id, 6)).status).toBe(403);
    expect((await postTo(owner.jar, `/plans/${id}`, removeForm)).status).toBe(302);
  });

  it("lets someone leave a plan shared with them, once confirmed", async () => {
    const owner = await signIn({ email: "owner.left@example.com" });
    const friend = await signIn({ email: "friend.leaving@example.com" });
    const id = await savePlanAs(owner);
    await joinBy(friend, await makeInviteLink(owner, id));

    expect((await postTo(friend.jar, `/plans/${id}`, { intent: "leave" })).status).toBe(400);
    const left = await postTo(friend.jar, `/plans/${id}`, { intent: "leave", confirm: "yes" });

    expect(left.headers.get("Location")).toBe("/my-plans");
    expect(await sharedWithMe(friend)).toEqual([]);
    expect((await saveChanges(friend.jar, id, 6)).status).toBe(403);
  });

  it("takes a deleted plan off everyone's Shared with me", async () => {
    const owner = await signIn({ email: "owner.deleting.shared@example.com" });
    const friend = await signIn({ email: "friend.losing.plan@example.com" });
    const id = await savePlanAs(owner);
    await joinBy(friend, await makeInviteLink(owner, id));

    await postTo(owner.jar, `/plans/${id}`, { intent: "delete", confirm: "yes" });

    expect(await sharedWithMe(friend)).toEqual([]);
    const left = await env.CORE_DB.prepare("SELECT COUNT(*) AS count FROM plan_collaborators WHERE plan_id = ?")
      .bind(id)
      .first<{ count: number }>();
    expect(left!.count).toBe(0);
  });
});

describe("a plan with as many people as it can take", () => {
  it("can't be joined by anyone else", async () => {
    const owner = await signIn({ email: "owner.full@example.com" });
    const oneTooMany = await signIn({ email: "one.too.many@example.com" });
    const id = await savePlanAs(owner);
    const invitePath = await makeInviteLink(owner, id);
    await env.CORE_DB.batch(
      Array.from({ length: 50 }, (_, index) =>
        env.CORE_DB.prepare(
          "INSERT INTO plan_collaborators (plan_id, account_id, name, joined_at) VALUES (?, ?, NULL, ?)",
        ).bind(id, `test-account-${index}`, new Date().toISOString()),
      ),
    );

    expect((await page(oneTooMany.jar, invitePath)).text).toContain("is full");
    await joinBy(oneTooMany, invitePath);
    expect((await saveChanges(oneTooMany.jar, id, 6)).status).toBe(403);
  });
});
