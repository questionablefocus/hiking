import { describe, expect, it } from "vitest";

import { evenDays } from "~/lib/trip-plan";

import seedRoutes from "../fixtures/seed/routes/routes.json";
import { CookieJar, fetchAs, signIn, type SignedIn } from "./support/accounts";
import { textOf, textsOf } from "./support/html";
import { SITE, withSettings } from "./support/site";

const TOKEN_THAT_PASSES = "a-human";
const southDownsWay = seedRoutes.find((route) => route.slug === "south-downs-way")!;
const ANONYMOUS = new CookieJar();

/** A different made-up address per save, so the rate limit on saving never bites. */
let addressCount = 0;

/** Saves a 5-day South Downs Way plan as the planner does, as whoever this browser is, and gives its ID. */
async function savePlanAs(jar: CookieJar): Promise<string> {
  addressCount += 1;
  const stretch = { direction: "forward" as const, fromKm: 0, toKm: southDownsWay.distance_m / 1000 };
  const response = await fetchAs(jar, "/api/plans", {
    method: "POST",
    headers: { "Content-Type": "application/json", "CF-Connecting-IP": `198.51.100.${addressCount}`, Origin: SITE },
    body: JSON.stringify({
      turnstileToken: TOKEN_THAT_PASSES,
      routeId: southDownsWay.id,
      inputs: { ...stretch, days: evenDays(stretch, 5) },
      starred: [],
    }),
  });
  expect(response.status).toBe(201);
  return (await response.json<{ id: string }>()).id;
}

/** Saves a plan while signed out, as anyone could before accounts (and still can where signing in is off). */
function saveAnonymousPlan(): Promise<string> {
  return withSettings({ AUTH_ISSUER: "" }, () => savePlanAs(ANONYMOUS));
}

/** The plans "My plans" links to, by ID. */
async function myPlanIds({ jar }: SignedIn): Promise<string[]> {
  const page = await (await fetchAs(jar, "/my-plans")).text();
  return [...page.matchAll(/href="\/plans\/([\w-]{22})"/g)].map((match) => match[1]);
}

async function planPage(jar: CookieJar, id: string) {
  const response = await fetchAs(jar, `/plans/${id}`);
  const html = await response.text();
  return { status: response.status, cache: response.headers.get("X-Page-Cache"), text: await textOf(html, "body") };
}

/** Posts one of a plan page's forms, from hiking's own page unless `origin` says otherwise (empty: none sent). */
function postToPlan(jar: CookieJar, id: string, form: Record<string, string>, origin = SITE): Promise<Response> {
  const headers = origin ? { Origin: origin } : undefined;
  return fetchAs(jar, `/plans/${id}`, { method: "POST", headers, body: new URLSearchParams(form) });
}

function saveACopy(jar: CookieJar, id: string, origin = SITE): Promise<Response> {
  return postToPlan(jar, id, { intent: "save-copy" }, origin);
}

function deletePlan(jar: CookieJar, id: string, confirm = "yes", origin = SITE): Promise<Response> {
  return postToPlan(jar, id, { intent: "delete", confirm }, origin);
}

describe("My plans", () => {
  it("lists a plan saved while signed in, with its days, route and distance", async () => {
    const ada = await signIn({ email: "ada@example.com" });

    const id = await savePlanAs(ada.jar);
    const page = await (await fetchAs(ada.jar, "/my-plans")).text();

    expect(await myPlanIds(ada)).toContain(id);
    expect((await textsOf(page, "ul[aria-label='My plans'] li"))[0]).toMatch(
      /^5-day trip on the South Downs Way \d+(\.\d)? km · saved \d+ \w+ \d{4}$/,
    );
  });

  it("shows only the account's own plans, though anyone with the link can see each one", async () => {
    const ada = await signIn({ email: "ada.only@example.com" });
    const grace = await signIn({ email: "grace.only@example.com" });
    const adasPlan = await savePlanAs(ada.jar);

    expect(await myPlanIds(grace)).not.toContain(adasPlan);
    expect((await planPage(grace.jar, adasPlan)).status).toBe(200);
    expect((await planPage(ANONYMOUS, adasPlan)).status).toBe(200);
  });

  it("never lists a plan saved while signed out", async () => {
    const anonymousPlan = await saveAnonymousPlan();
    const ada = await signIn({ email: "ada.anonymous@example.com" });

    expect(await myPlanIds(ada)).not.toContain(anonymousPlan);
    expect((await planPage(ada.jar, anonymousPlan)).text).toContain("Save a copy to My plans");
  });

  it("sends a signed-out visitor to sign in first, to come back to My plans", async () => {
    const response = await fetchAs(new CookieJar(), "/my-plans");

    expect(response.status).toBe(302);
    expect(response.headers.get("Location")).toBe("/auth/sign-in?return_to=%2Fmy-plans");
  });
});

describe("saving a copy of someone else's plan", () => {
  it("adds a copy to My plans and opens it for editing, leaving the original with its owner", async () => {
    const ada = await signIn({ email: "ada.copied@example.com" });
    const grace = await signIn({ email: "grace.copying@example.com" });
    const adasPlan = await savePlanAs(ada.jar);

    const response = await saveACopy(grace.jar, adasPlan);
    const copy = response.headers.get("Location")!.match(/^\/plans\/([\w-]{22})\/edit$/)![1];

    expect(response.status).toBe(302);
    expect(copy).not.toBe(adasPlan);
    expect(await myPlanIds(grace)).toEqual([copy]);
    expect(await myPlanIds(ada)).toEqual([adasPlan]);
    expect((await planPage(grace.jar, copy)).text).toContain("In My plans");
    expect((await planPage(grace.jar, adasPlan)).text).toContain("Save a copy to My plans");
  });

  it("isn't offered for your own plan, nor to anyone signed out", async () => {
    const ada = await signIn({ email: "ada.own@example.com" });
    const adasPlan = await savePlanAs(ada.jar);

    const own = await planPage(ada.jar, adasPlan);
    const anonymous = await planPage(ANONYMOUS, adasPlan);

    expect(own.text).toContain("In My plans");
    expect(own.text).not.toContain("Save a copy to My plans");
    expect(anonymous.text).not.toContain("My plans");
    expect((await saveACopy(ANONYMOUS, adasPlan)).status).toBe(403);
  });
});

describe("deleting a plan", () => {
  it("lets its owner delete it once confirmed, so its link stops working for everyone", async () => {
    const ada = await signIn({ email: "ada.deleting@example.com" });
    const grace = await signIn({ email: "grace.deleted@example.com" });
    const adasPlan = await savePlanAs(ada.jar);
    expect((await planPage(ada.jar, adasPlan)).text).toContain("Delete this plan");

    const response = await deletePlan(ada.jar, adasPlan);

    expect(response.status).toBe(302);
    expect(response.headers.get("Location")).toBe("/my-plans");
    expect(await myPlanIds(ada)).not.toContain(adasPlan);
    const pagesForEveryone = await Promise.all([ada.jar, grace.jar, ANONYMOUS].map((jar) => planPage(jar, adasPlan)));
    for (const page of pagesForEveryone) {
      expect(page.status).toBe(404);
      expect(page.text).toContain("This plan was deleted, or doesn't exist");
    }
  });

  it("stops serving any page showing the plan from the edge cache at once, under whatever URL it was kept", async () => {
    const ada = await signIn({ email: "ada.cached@example.com" });
    const adasPlan = await savePlanAs(ada.jar);
    const pagesShowingIt = [`/plans/${adasPlan}`, `/plans/${adasPlan}/`];

    await withSettings({ PAGE_CACHE: "on" }, async () => {
      const keptAs = await Promise.all(
        pagesShowingIt.map(async (path) => {
          await (await fetchAs(ANONYMOUS, path)).text();
          return (await fetchAs(ANONYMOUS, path)).headers.get("X-Page-Cache");
        }),
      );
      expect(keptAs).toEqual(["hit", "hit"]);

      await deletePlan(ada.jar, adasPlan);
      const afterwards = await Promise.all(pagesShowingIt.map((path) => fetchAs(ANONYMOUS, path)));

      expect(afterwards.map((page) => page.headers.get("X-Page-Cache"))).not.toContain("hit");
      expect(afterwards[0].status).toBe(404);
    });
  });

  it("is only for its owner, from hiking's own pages, once confirmed", async () => {
    const ada = await signIn({ email: "ada.keeping@example.com" });
    const grace = await signIn({ email: "grace.trying@example.com" });
    const adasPlan = await savePlanAs(ada.jar);

    expect((await planPage(grace.jar, adasPlan)).text).not.toContain("Delete this plan");
    expect((await deletePlan(grace.jar, adasPlan)).status).toBe(403);
    expect((await deletePlan(ANONYMOUS, adasPlan)).status).toBe(403);
    // React Router refuses another site's action itself, before ours runs; ours also refuses a POST without Origin.
    expect((await deletePlan(ada.jar, adasPlan, "yes", "https://elsewhere.example")).status).toBe(400);
    expect((await deletePlan(ada.jar, adasPlan, "yes", "")).status).toBe(403);
    expect((await deletePlan(ada.jar, adasPlan, "")).status).toBe(400);
    expect((await planPage(ANONYMOUS, adasPlan)).status).toBe(200);
    expect(await myPlanIds(ada)).toContain(adasPlan);
  });
});

describe("a change to a plan that can't be made", () => {
  it("says why, with a way back to the plan", async () => {
    const ada = await signIn({ email: "ada.why@example.com" });
    const adasPlan = await savePlanAs(ada.jar);

    const signedOut = await saveACopy(ANONYMOUS, adasPlan);
    const unconfirmed = await deletePlan(ada.jar, adasPlan, "");
    const unknown = await postToPlan(ada.jar, adasPlan, { intent: "rename" });

    expect(signedOut.status).toBe(403);
    expect(await textOf(await signedOut.text(), "main")).toContain("You've been signed out. Sign in again");
    expect(await textOf(await unconfirmed.text(), "main")).toContain("Tick the box to confirm");
    expect(unknown.status).toBe(400);
    expect(await textOf(await unknown.text(), "main")).toContain("Back to the plan");
  });
});
