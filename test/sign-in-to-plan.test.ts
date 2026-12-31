import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

import { evenDays } from "~/lib/trip-plan";

import seedRoutes from "../fixtures/seed/routes/routes.json";
import { CookieJar, fetchAs, signIn } from "./support/accounts";
import { textOf } from "./support/html";
import { SITE, settingsForEveryTest } from "./support/site";

const PLANNER = "/routes/south-downs-way/plan";
const southDownsWay = seedRoutes.find((route) => route.slug === "south-downs-way")!;
const stretch = { direction: "forward" as const, fromKm: 0, toKm: southDownsWay.distance_m / 1000 };
const PLAN_TO_SAVE = {
  turnstileToken: null,
  routeId: southDownsWay.id,
  inputs: { ...stretch, days: evenDays(stretch, 5) },
  starred: [],
};

/** A different made-up address per save, so the rate limit on saving never bites. */
let addressCount = 0;

/** Saves a plan as the planner does, as whoever this browser is, from hiking's own page unless `origin` is empty. */
function postPlan(jar: CookieJar, body: object, origin = SITE): Promise<Response> {
  addressCount += 1;
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "CF-Connecting-IP": `198.51.100.${addressCount}`,
  };
  if (origin) headers.Origin = origin;
  return fetchAs(jar, "/api/plans", { method: "POST", headers, body: JSON.stringify(body) });
}

async function planCount(): Promise<number> {
  return (await env.CORE_DB.prepare("SELECT COUNT(*) AS count FROM plans").first<{ count: number }>())!.count;
}

describe("planning a trip, where signing in is on", () => {
  it("asks someone signed out to sign in before the planner opens, then brings them back to it", async () => {
    const signedOut = await fetchAs(new CookieJar(), PLANNER);

    expect(signedOut.status).toBe(302);
    expect(signedOut.headers.get("Location")).toBe(`/auth/sign-in?return_to=${encodeURIComponent(PLANNER)}`);
    expect(signedOut.headers.get("Cache-Control")).toBe("no-store");

    const ada = await signIn({ email: "ada.planning@example.com", returnTo: PLANNER });

    expect(ada.landedOn).toBe(PLANNER);
    const planner = await fetchAs(ada.jar, PLANNER);
    expect(planner.status).toBe(200);
    expect(await textOf(await planner.text(), "h2")).toBe("Plan a trip");
  });

  it("comes back to the planner itself when the planner was opened by a link in the page", async () => {
    const signedOut = await fetchAs(new CookieJar(), `${PLANNER}.data?_routes=routes%2Fplan`);

    // The page's data says where to go instead, as a whole-page load (React Router's single fetch format).
    const redirect = await signedOut.text();
    expect(redirect).toContain(`"redirect","/auth/sign-in?return_to=${encodeURIComponent(PLANNER)}"`);
    expect(redirect).toContain('"reload",true');
  });

  it("keeps the plan to start from through signing in", async () => {
    const ada = await signIn({ email: "ada.starting@example.com" });
    const { id } = await (await postPlan(ada.jar, PLAN_TO_SAVE)).json<{ id: string }>();
    const editACopy = `${PLANNER}?from=${id}`;

    const signedOut = await fetchAs(new CookieJar(), editACopy);

    expect(signedOut.headers.get("Location")).toBe(`/auth/sign-in?return_to=${encodeURIComponent(editACopy)}`);
  });

  it("saves a plan only for someone signed in, as theirs, without a robot check", async () => {
    const before = await planCount();
    const signedOut = await postPlan(new CookieJar(), { ...PLAN_TO_SAVE, turnstileToken: "a-human" });

    expect(signedOut.status).toBe(401);
    expect(await signedOut.json()).toEqual({ error: "Sign in to save a plan" });
    expect(await planCount()).toBe(before);

    const ada = await signIn({ email: "ada.saving@example.com" });
    const saved = await postPlan(ada.jar, PLAN_TO_SAVE);

    expect(saved.status).toBe(201);
    const { id } = await saved.json<{ id: string }>();
    expect(await (await fetchAs(ada.jar, "/my-plans")).text()).toContain(`href="/plans/${id}"`);
  });

  it("refuses a signed-in save that doesn't come from hiking's own pages", async () => {
    const ada = await signIn({ email: "ada.elsewhere@example.com" });
    const before = await planCount();

    const response = await postPlan(ada.jar, PLAN_TO_SAVE, "");

    expect(response.status).toBe(403);
    expect(await planCount()).toBe(before);
  });

  it("lets anyone read a shared plan, and asks someone signed out to sign in to save a copy", async () => {
    const ada = await signIn({ email: "ada.sharing@example.com" });
    const { id } = await (await postPlan(ada.jar, PLAN_TO_SAVE)).json<{ id: string }>();

    const page = await fetchAs(new CookieJar(), `/plans/${id}`);
    const html = await page.text();

    expect(page.status).toBe(200);
    expect(await textOf(html, "body")).toContain("Sign in to save a copy");
    expect(html).toContain(`href="/auth/sign-in?return_to=${encodeURIComponent(`/plans/${id}`)}"`);
  });
});

describe("planning a trip, where signing in is off (production until go-live)", () => {
  settingsForEveryTest({ AUTH_ISSUER: "" });

  it("opens the planner for anyone, and saves their plan once Turnstile agrees", async () => {
    const anyone = new CookieJar();

    expect((await fetchAs(anyone, PLANNER)).status).toBe(200);
    expect((await postPlan(anyone, { ...PLAN_TO_SAVE, turnstileToken: "a-robot" })).status).toBe(403);
    const saved = await postPlan(anyone, { ...PLAN_TO_SAVE, turnstileToken: "a-human" });
    expect(saved.status).toBe(201);

    const { id } = await saved.json<{ id: string }>();
    expect(await textOf(await (await fetchAs(anyone, `/plans/${id}`)).text(), "body")).not.toContain("Sign in");
  });
});
